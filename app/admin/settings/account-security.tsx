'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { formatDate } from '@/lib/format';
import { PasskeyRequestError, passkeyRequest } from '../passkey-client';
import { adminReadAborted, useAdminData } from '../admin-data';
import { AccountDetails } from './account-details';

type Account = { configured: boolean; keys: { id: string; createdAt: string }[] };
type PasskeyDialog = { kind: 'add' } | { kind: 'remove'; id: string };

function useAccountResource<T>(resource: 'account' | 'passkeys') {
  const admin = useAdminData();
  const [value, setValue] = useState(() => admin.get<T>(resource));
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    void admin.read<T>(resource, attempt ? 0 : 30_000, async signal => {
      const response = await admin.request(`/api/admin/${resource}`, { signal });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (resource === 'account' && typeof result?.username !== 'string') throw new Error();
      return result;
    }).then(result => {
      if (disposed) return;
      setValue(result);
      setLoadError(false);
    }).catch(failure => { if (!disposed && !adminReadAborted(failure)) setLoadError(true); });
    return () => { disposed = true; };
  }, [admin, attempt, resource]);

  function update(next: T) {
    admin.set(resource, next);
    setValue(next);
    setLoadError(false);
  }

  return { value, loadError, loading: value === undefined && !loadError, update, reload: () => setAttempt(value => value + 1) };
}

export function AccountSecurity() {
  const details = useAccountResource<{ username: string }>('account');
  const passkeys = useAccountResource<Account>('passkeys');
  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Account &amp; security</h2>
      <p>Manage your sign-in methods and active sessions.</p>
    </header>
    {details.loading || passkeys.loading ? <RouteLoading>Loading account settings…</RouteLoading>
      : <AccountDetails username={details.value?.username} loadError={details.loadError} onRetry={details.reload}
        onSave={username => details.update({ username })} passkeys={<Passkeys account={passkeys.value}
          loadError={passkeys.loadError} onReload={passkeys.reload} onChange={passkeys.update} />} />}
  </section>;
}

function Passkeys({ account, loadError, onReload, onChange }: {
  account?: Account; loadError: boolean; onReload: () => void; onChange: (account: Account) => void;
}) {
  const showToast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<PasskeyDialog>();
  const passkeyHeading = useRef<HTMLHeadingElement>(null);
  const validation = useFieldValidation({ password: password ? undefined : 'Enter your current admin password.' });
  const remove = dialog?.kind === 'remove' ? dialog.id : undefined;
  const keyCount = account?.keys.length ?? 0;

  function closeDialog() {
    setDialog(undefined);
    setPassword('');
    setError('');
    validation.reset();
  }

  async function changePasskey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!dialog || busy || !validation.validateForm(event.currentTarget)) return;
    setBusy(true);
    try {
      if (remove) {
        await passkeyRequest({ action: 'remove', id: remove, password });
        if (account) onChange({ ...account, keys: account.keys.filter(key => key.id !== remove) });
        showToast('Passkey removed.');
      } else {
        const { startRegistration, browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
        if (!browserSupportsWebAuthn()) throw new Error('Passkeys are unavailable in this browser.');
        const optionsJSON = await passkeyRequest<Parameters<typeof startRegistration>[0]['optionsJSON']>({ action: 'register-options', password });
        const response = await startRegistration({ optionsJSON });
        await passkeyRequest({ action: 'register', response });
        showToast('Passkey ready for your next sign-in.');
      }
      closeDialog();
      onReload();
    } catch (failure) {
      if (failure instanceof PasskeyRequestError && failure.field === 'password') {
        validation.showFieldError('password', failure.message);
      } else setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message
        : remove ? 'Could not remove the passkey. Try again.' : 'Passkey setup did not complete. Try again.');
    } finally { setBusy(false); }
  }

  return <section className="admin-account-section" aria-labelledby="account-passkeys-title">
    <div className="admin-account-heading">
      <div>
        <h3 id="account-passkeys-title" ref={passkeyHeading} tabIndex={-1}>Passkeys</h3>
        {account?.configured ? <p role="status">{keyCount ? `${keyCount} ${keyCount === 1 ? 'passkey' : 'passkeys'} saved` : 'No passkeys added'}</p>
          : account && <p role="status">Configure <code>ADMIN_PASSKEY_ORIGIN</code> to use passkeys at this address.</p>}
      </div>
      {account?.configured && <button type="button" className="staff-button" aria-haspopup="dialog"
        disabled={busy} onClick={() => setDialog({ kind: 'add' })}>Add a passkey</button>}
    </div>
    {loadError && <p role="alert" className="workspace-error">Could not load passkeys.{' '}
      <button type="button" className="staff-button" onClick={onReload}>Retry</button>
    </p>}
    {account?.configured && keyCount > 0 && <ul className="admin-passkey-list" aria-label="Saved passkeys">
      {account.keys.map(({ id, createdAt }) => <li key={id}>
        <span className="admin-passkey-details">
          <span>Added <time dateTime={createdAt}>{formatDate(createdAt, { dateStyle: 'medium' })}</time></span>
          <code>{id.slice(0, 8)}</code>
        </span>
        <button type="button" className="staff-button" disabled={busy} aria-haspopup="dialog"
          aria-label={`Remove passkey ${id.slice(0, 8)}`} onClick={() => setDialog({ kind: 'remove', id })}>Remove</button>
      </li>)}
    </ul>}
    {dialog && <ConfirmationDialog title={remove ? `Remove passkey ${remove.slice(0, 8)}?` : 'Add a passkey'}
      description={remove ? 'You’ll need your password or another passkey to sign in.' : 'Your browser will ask where to save the passkey.'}
      confirmLabel={remove ? 'Remove passkey' : 'Add a passkey'} confirmTone={remove ? 'danger' : 'primary'}
      pendingLabel={remove ? 'Removing…' : 'Setting up passkey…'} pending={busy} error={error} fallbackFocus={passkeyHeading}
      onCancel={closeDialog} onConfirm={changePasskey}>
      <div className="form-field">
        <label>Current admin password
          <input type="password" className="desk-key-field" autoComplete="current-password" value={password} required disabled={busy}
            placeholder={fieldExamples.currentPassword} {...validation.fieldProps('password', setPassword)} />
        </label>
        <FieldError {...validation.fieldError('password')} />
      </div>
    </ConfirmationDialog>}
  </section>;
}
