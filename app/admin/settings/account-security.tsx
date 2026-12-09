'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { PasskeyRequestError, passkeyRequest } from '../passkey-client';
import { AccountDetails } from './account-details';

type Account = { configured: boolean; keys: { id: string; createdAt: string }[] };
type PasskeyDialog = { kind: 'add' } | { kind: 'remove'; id: string };

export function AccountSecurity() {
  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Account &amp; security</h2>
      <p>Manage your sign-in methods and active sessions.</p>
    </header>
    <AccountDetails passkeys={<Passkeys />} />
  </section>;
}

function Passkeys() {
  const showToast = useToast();
  const [account, setAccount] = useState<Account>();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<PasskeyDialog>();
  const [attempt, setAttempt] = useState(0);
  const passkeyHeading = useRef<HTMLHeadingElement>(null);
  const validation = useFieldValidation({ password: password ? undefined : 'Enter your current admin password.' });
  const remove = dialog?.kind === 'remove' ? dialog.id : undefined;
  const keyCount = account?.keys.length ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(false);
    fetch('/api/admin/passkeys', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error();
        const account = await response.json();
        if (!controller.signal.aborted) setAccount(account);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [attempt]);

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
        setAccount(current => current && { ...current, keys: current.keys.filter(key => key.id !== remove) });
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
      setAttempt((current) => current + 1);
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
          : account ? <p role="status">Configure <code>ADMIN_PASSKEY_ORIGIN</code> to use passkeys at this address.</p>
            : !loadError && <p role="status">Loading passkeys…</p>}
      </div>
      {account?.configured && <button type="button" className="staff-button" aria-haspopup="dialog"
        disabled={busy} onClick={() => setDialog({ kind: 'add' })}>Add a passkey</button>}
    </div>
    {loadError && <p role="alert" className="workspace-error">Could not load passkeys.{' '}
      <button type="button" className="staff-button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </p>}
    {account?.configured && keyCount > 0 && <ul className="workspace-source-list" aria-label="Saved passkeys">
      {account.keys.map(({ id, createdAt }) => <li key={id}>
        <span>Added {new Date(createdAt).toLocaleDateString()} · {id.slice(0, 8)}</span>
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
