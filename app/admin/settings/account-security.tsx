'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';
import { formatDate } from '@/lib/format';
import { PasskeyRequestError, passkeyRequest } from '../passkey-client';
import { adminReadAborted, useAdminData } from '../admin-data';
import { AccountDetails } from './account-details';

type Account = { configured: boolean; keys: { id: string; createdAt: string }[] };

function useAccountResource<T>(resource: 'account' | 'passkeys') {
  const admin = useAdminData();
  const [value, setValue] = useState(() => admin.get<T>(resource));
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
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
    }).catch(failure => { if (!disposed && !adminReadAborted(failure)) setLoadError(true); })
      .finally(() => { if (!disposed) setRetrying(false); });
    return () => { disposed = true; };
  }, [admin, attempt, resource]);

  function update(next: T) {
    admin.set(resource, next);
    setValue(next);
    setLoadError(false);
  }

  function reload() {
    setRetrying(true);
    setAttempt(value => value + 1);
  }

  return { value, loadError, loading: value === undefined && !loadError, retrying, update, reload };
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
      : <AccountDetails username={details.value?.username} loadError={details.loadError} retrying={details.retrying} onRetry={details.reload}
        onSave={username => details.update({ username })} passkeys={<Passkeys account={passkeys.value}
          loadError={passkeys.loadError} retrying={passkeys.retrying} onReload={passkeys.reload} onChange={passkeys.update} />} />}
  </section>;
}

function Passkeys({ account, loadError, retrying, onReload, onChange }: {
  account?: Account; loadError: boolean; retrying: boolean; onReload: () => void; onChange: (account: Account) => void;
}) {
  const showToast = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'add' | 'remove'>();
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [remove, setRemove] = useState<string>();
  const [removeError, setRemoveError] = useState('');
  const passkeyHeading = useRef<HTMLHeadingElement>(null);
  const listToggle = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const validation = useFieldValidation({ password: password ? undefined : 'Enter your current admin password.' });
  const keyCount = account?.keys.length ?? 0;

  useEffect(() => { if (remove) cancelRemoval.current?.focus(); }, [remove]);

  function closeDialog() {
    setAdding(false);
    setPassword('');
    setError('');
    validation.reset();
  }

  async function addPasskey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (busy || !validation.validateForm(event.currentTarget)) return;
    setBusy('add');
    try {
      const { startRegistration, browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
      if (!browserSupportsWebAuthn()) throw new Error('Passkeys are unavailable in this browser.');
      const optionsJSON = await passkeyRequest<Parameters<typeof startRegistration>[0]['optionsJSON']>({ action: 'register-options', password });
      const response = await startRegistration({ optionsJSON });
      await passkeyRequest({ action: 'register', response });
      showToast('Passkey ready for your next sign-in.');
      closeDialog();
      onReload();
    } catch (failure) {
      if (failure instanceof PasskeyRequestError && failure.field === 'password') {
        validation.showFieldError('password', failure.message);
      } else setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message
        : 'Passkey setup did not complete. Try again.');
    } finally { setBusy(undefined); }
  }

  function resetRemoval() {
    setRemove(undefined);
    setRemoveError('');
  }

  function cancelRemove() {
    resetRemoval();
    requestAnimationFrame(() => removeTrigger.current?.focus());
  }

  async function removePasskey() {
    if (!account || !remove || busy) return;
    setRemoveError('');
    setBusy('remove');
    try {
      await passkeyRequest({ action: 'remove', id: remove });
      const keys = account.keys.filter(key => key.id !== remove);
      onChange({ ...account, keys });
      resetRemoval();
      if (!keys.length) setExpanded(false);
      showToast('Passkey removed.');
      onReload();
      requestAnimationFrame(() => (listToggle.current ?? passkeyHeading.current)?.focus());
    } catch (failure) {
      setRemoveError(failure instanceof Error ? failure.message : 'Could not remove the passkey. Try again.');
    } finally { setBusy(undefined); }
  }

  return <section className="admin-account-section" aria-labelledby="account-passkeys-title">
    <div className="admin-account-heading">
      <div>
        <h3 id="account-passkeys-title" ref={passkeyHeading} tabIndex={-1}>Passkeys</h3>
        {account?.configured && keyCount > 0 && <button type="button" ref={listToggle} className="admin-passkey-toggle"
          aria-expanded={expanded} aria-controls={listId} disabled={busy === 'remove'} onClick={() => {
            if (expanded) resetRemoval();
            setExpanded(!expanded);
          }}>
          {keyCount} {keyCount === 1 ? 'passkey' : 'passkeys'} saved
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m4 2.75 3.25 3.25L4 9.25" />
          </svg>
        </button>}
        {account?.configured && keyCount === 0 && <p role="status">No passkeys added</p>}
        {account?.configured === false && <p role="status">Configure <code>ADMIN_PASSKEY_ORIGIN</code> to use passkeys at this address.</p>}
      </div>
      {account?.configured && <button type="button" className="staff-button" aria-haspopup="dialog"
        disabled={Boolean(busy)} onClick={() => { resetRemoval(); setAdding(true); }}>Add a passkey</button>}
    </div>
    {loadError && <WorkspaceRetryFeedback message="Could not load passkeys." retrying={retrying} onRetry={onReload} />}
    {account?.configured && keyCount > 0 && <ul id={listId} className="admin-passkey-list" aria-label="Saved passkeys" hidden={!expanded}>
      {account.keys.map(({ id, createdAt }) => <li key={id}>
        <span className="admin-passkey-details">
          <span>Added <time dateTime={createdAt}>{formatDate(createdAt, { dateStyle: 'medium' })}</time></span>
          <code title={id.slice(0, 8)}>{id.slice(0, 8)}</code>
        </span>
        <button type="button" className="admin-passkey-action admin-passkey-remove" hidden={remove === id} disabled={Boolean(busy)}
          aria-label={`Remove passkey ${id.slice(0, 8)}`} title="Remove passkey" onClick={event => {
            removeTrigger.current = event.currentTarget;
            setRemoveError('');
            setRemove(id);
          }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" />
          </svg>
        </button>
        {remove === id && <div className="admin-passkey-confirm" role="group" aria-label={`Remove passkey ${id.slice(0, 8)}`}
          onKeyDown={event => { if (event.key === 'Escape' && !busy) cancelRemove(); }}>
          <span>Remove?</span>
          <button type="button" ref={cancelRemoval} className="admin-passkey-action" disabled={Boolean(busy)}
            aria-label="Cancel removal" title="Cancel removal" onClick={cancelRemove}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <button type="button" className="admin-passkey-action admin-passkey-confirm-action" disabled={Boolean(busy)}
            aria-busy={busy === 'remove' || undefined} aria-label={busy === 'remove' ? 'Removing passkey' : 'Confirm removal'}
            title="Confirm removal" onClick={() => void removePasskey()}>
            {busy === 'remove' ? <SpinnerIcon /> : <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 4 4L19 6" />
            </svg>}
          </button>
        </div>}
        {remove === id && removeError && <p className="workspace-error admin-passkey-error" role="alert">{removeError}</p>}
      </li>)}
    </ul>}
    {adding && <ConfirmationDialog title="Add a passkey" description="Your browser will ask where to save the passkey."
      confirmLabel="Add a passkey" confirmTone="primary" pendingLabel="Setting up passkey…"
      pending={busy === 'add'} error={error} fallbackFocus={passkeyHeading} onCancel={closeDialog} onConfirm={addPasskey}>
      <div className="form-field">
        <label>Current admin password
          <input type="password" className="desk-key-field" autoComplete="current-password" value={password} required disabled={busy === 'add'}
            placeholder={fieldExamples.currentPassword} {...validation.fieldProps('password', setPassword)} />
        </label>
        <FieldError {...validation.fieldError('password')} />
      </div>
    </ConfirmationDialog>}
  </section>;
}
