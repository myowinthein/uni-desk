'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { PasskeyRequestError, passkeyRequest } from '../passkey-client';
import { AccountDetails } from './account-details';

type Account = { configured: boolean; keys: { id: string; createdAt: string }[] };

export function AccountSecurity() {
  const showToast = useToast();
  const [account, setAccount] = useState<Account>();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState('');
  const [attempt, setAttempt] = useState(0);
  const passkeyHeading = useRef<HTMLHeadingElement>(null);
  const validation = useFieldValidation({ password: password ? undefined : 'Enter your current admin password.' });

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/passkeys', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => { if (!response.ok) throw new Error(); setAccount(await response.json()); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load passkeys.'); });
    return () => controller.abort();
  }, [attempt]);

  async function changePasskey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (busy || !validation.validateForm(event.currentTarget)) return;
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
      setRemove('');
      setPassword('');
      validation.reset();
      setAttempt((current) => current + 1);
    } catch (failure) {
      if (failure instanceof PasskeyRequestError && failure.field === 'password') {
        validation.showFieldError('password', failure.message);
      } else setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message
        : remove ? 'Could not remove the passkey. Try again.' : 'Passkey setup did not complete. Try again.');
    } finally { setBusy(false); }
  }

  const passwordField = <div className="form-field">
    <label>Current admin password
      <input type="password" className="desk-key-field" autoComplete="current-password" value={password} required disabled={busy}
        placeholder={fieldExamples.currentPassword}
        {...validation.fieldProps('password', setPassword)} />
    </label>
    <FieldError {...validation.fieldError('password')} />
  </div>;

  return <section className="workspace-page-section workspace-card">
    <h2>Account &amp; security</h2>
    <AccountDetails />
    <section className="admin-account-section" aria-labelledby="account-passkeys-title">
    <h3 id="account-passkeys-title" ref={passkeyHeading} tabIndex={-1}>Passkeys</h3>
    <p>Use a passkey for routine sign-in. Keep your admin password for recovery.</p>
    {account?.configured === false && <p role="status">Configure <code>ADMIN_PASSKEY_ORIGIN</code> to use passkeys at this address.</p>}
    {!account && !error && <p role="status">Loading sign-in settings…</p>}
    {account?.configured && <>
      {!remove && <form className="workspace-form" onSubmit={changePasskey} noValidate>
        {passwordField}
        {error && <p role="alert" className="workspace-error">{error}</p>}
        <PendingButton type="submit" className="staff-button" pending={busy} pendingLabel="Setting up passkey…">
          Add a passkey
        </PendingButton>
      </form>}
      {account.keys.length > 0 && <ul className="workspace-source-list" aria-label="Saved passkeys">
        {account.keys.map(({ id, createdAt }) => <li key={id}>
          <span>Added {new Date(createdAt).toLocaleDateString()} · {id.slice(0, 8)}</span>
          <button type="button" className="staff-button" disabled={busy} aria-haspopup="dialog"
            aria-label={`Remove passkey ${id.slice(0, 8)}`} onClick={() => {
              setError('');
              validation.reset();
              setRemove(id);
            }}>Remove</button>
        </li>)}
      </ul>}
      {remove && <ConfirmationDialog title={`Remove passkey ${remove.slice(0, 8)}?`}
        description="You’ll need your password or another passkey to sign in."
        confirmLabel="Remove passkey" pendingLabel="Removing…" pending={busy} error={error} fallbackFocus={passkeyHeading}
        onCancel={() => { setRemove(''); setPassword(''); setError(''); validation.reset(); }} onConfirm={changePasskey}>
        {passwordField}
      </ConfirmationDialog>}
    </>}
    {error && !account?.configured && <p role="alert" className="workspace-error">{error}{!account && <> <button type="button" className="staff-button" onClick={() => { setError(''); setAttempt((n) => n + 1); }}>Retry</button></>}</p>}
    </section>
  </section>;
}
