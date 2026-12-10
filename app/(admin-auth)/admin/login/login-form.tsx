'use client';

import { useState } from 'react';
import { passkeyRequest } from '@/app/admin/passkey-client';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';

export function AdminLoginForm({ passkeysConfigured }: { passkeysConfigured: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const validation = useFieldValidation({
    username: username ? undefined : 'Enter your username.',
    password: password ? undefined : 'Enter your password.',
  });

  const [passkeyBusy, setPasskeyBusy] = useState(false);

  async function signInWithPasskey() {
    setPasskeyBusy(true);
    setError('');
    try {
      const { startAuthentication, browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
      if (!browserSupportsWebAuthn()) throw new Error('Passkeys are unavailable in this browser.');
      const optionsJSON = await passkeyRequest<Parameters<typeof startAuthentication>[0]['optionsJSON']>({ action: 'sign-in-options' });
      const response = await startAuthentication({ optionsJSON });
      await passkeyRequest({ action: 'sign-in', response });
      window.location.replace('/admin');
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message : 'Passkey sign-in did not complete. Try again or use your password.');
    } finally { setPasskeyBusy(false); }
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    if (loading || passkeyBusy || !validation.validateForm(e.currentTarget)) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(typeof data?.error === 'string' ? data.error : 'Could not sign in. Please try again.');
        return;
      }
      window.location.replace('/admin');
    } catch {
      setError('Couldn’t connect. Check your connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="desk-theme staff-login">
      <form onSubmit={handleSubmit} className="staff-login-card" aria-labelledby="admin-sign-in-title" noValidate>
        <header>
          <div className="entry-form-heading">
            <h1 id="admin-sign-in-title">Admin sign-in</h1>
            <ThemeToggle />
          </div>
          <p>Manage Uni Desk chats, workspaces, and sources.</p>
        </header>
        <div className="form-field">
          <label className="login-field">Username
            <input type="text" autoComplete="username" value={username} required style={inputStyle} placeholder={fieldExamples.username}
              {...validation.fieldProps('username', setUsername)} />
          </label>
          <FieldError {...validation.fieldError('username')} />
        </div>
        <div className="form-field">
          <label className="login-field">Password
            <input type="password" autoComplete="current-password" value={password} required style={inputStyle} placeholder="Enter your password"
              {...validation.fieldProps('password', setPassword)} />
          </label>
          <FieldError {...validation.fieldError('password')} />
        </div>
        {error && <div role="alert" className="admin-action-error">{error}</div>}
        <PendingButton type="submit" disabled={passkeyBusy} className="desk-primary" pending={loading} pendingLabel="Signing in…">
          {passkeysConfigured ? 'Sign in with password' : 'Sign in'}
        </PendingButton>
        {passkeysConfigured && <>
          <p className="staff-login-divider">or</p>
          <PendingButton className="workspace-button" disabled={loading} pending={passkeyBusy}
            pendingLabel="Waiting for passkey…" onClick={signInWithPasskey}>
            Sign in with a passkey
          </PendingButton>
        </>}
      </form>
    </main>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  minWidth: 0,
  paddingInline: 12,
  fontSize: 14,
  border: '1px solid var(--field-border)',
  borderRadius: 8,
  color: 'var(--text)',
  fontFamily: 'inherit',
  background: 'var(--bg-surface)',
};
