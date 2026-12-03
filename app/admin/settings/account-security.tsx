'use client';

import { useEffect, useState } from 'react';
import { FieldError } from '@/app/components/FieldError';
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
      } else setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message : 'Passkey setup did not complete. Try again.');
    } finally { setBusy(false); }
  }

  return <section className="workspace-page-section workspace-card">
    <h2>Account &amp; security</h2>
    <AccountDetails />
    <section className="admin-account-section" aria-labelledby="account-passkeys-title">
    <h3 id="account-passkeys-title">Passkeys</h3>
    <p>Use a passkey for routine sign-in. Keep your admin password for recovery.</p>
    {account?.configured === false && <p role="status">Configure <code>ADMIN_PASSKEY_ORIGIN</code> to use passkeys at this address.</p>}
    {!account && !error && <p role="status">Loading sign-in settings…</p>}
    {account?.configured && <form className="workspace-form" onSubmit={changePasskey} noValidate>
      <div className="form-field">
        <label>Current admin password
          <input type="password" className="desk-key-field" autoComplete="current-password" value={password} required disabled={busy}
            {...validation.fieldProps('password', setPassword)} />
        </label>
        <FieldError {...validation.fieldError('password')} />
      </div>
      {error && <p role="alert" className="workspace-error">{error}</p>}
      {remove ? <div className="workspace-actions">
        <button type="button" className="staff-button" onClick={() => setRemove('')} disabled={busy}>Keep passkey</button>
        <PendingButton type="submit" className="staff-button staff-danger" pending={busy} pendingLabel="Removing…">
          Confirm removal
        </PendingButton>
      </div> : <PendingButton type="submit" className="staff-button" pending={busy} pendingLabel="Setting up passkey…">
        Add a passkey
      </PendingButton>}
      {account.keys.length > 0 && <ul className="workspace-source-list" aria-label="Saved passkeys">
        {account.keys.map(({ id, createdAt }) => <li key={id}>
          <span>Added {new Date(createdAt).toLocaleDateString()} · {id.slice(0, 8)}</span>
          <button type="button" className="staff-button" disabled={busy || remove === id}
            aria-label={`Remove passkey ${id.slice(0, 8)}`} onClick={() => setRemove(id)}>Remove</button>
        </li>)}
      </ul>}
    </form>}
    {error && !account?.configured && <p role="alert" className="workspace-error">{error}{!account && <> <button type="button" className="staff-button" onClick={() => { setError(''); setAttempt((n) => n + 1); }}>Retry</button></>}</p>}
    </section>
  </section>;
}
