'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { passkeyRequest } from '../passkey-client';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { PendingButton } from '@/app/components/PendingButton';

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
      router.push('/admin');
    } catch (failure) {
      setError(failure instanceof Error && failure.name !== 'NotAllowedError' ? failure.message : 'Passkey sign-in did not complete. Try again or use your password.');
    } finally { setPasskeyBusy(false); }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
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
      router.push('/admin');
    } catch {
      setError('Could not connect to sign in. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="staff-login">
      <div className="staff-login-layout">
        <div className="staff-login-brand">
          <Link href="/" className="staff-brand">
            <span className="desk-mark" aria-hidden="true" />
            Uni Desk
          </Link>
        </div>
        <form onSubmit={handleSubmit} className="staff-login-card">
          <header>
            <div className="entry-form-heading">
              <h1>Admin login</h1>
              <ThemeToggle />
            </div>
            <p>Sign in to manage conversations, leads, and sources.</p>
          </header>

          {error && <div role="alert" className="admin-action-error">{error}</div>}

          <label className="login-field">
            Username
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              style={inputStyle}
            />
          </label>
          <label className="login-field">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={inputStyle}
            />
          </label>
          <PendingButton type="submit" disabled={passkeyBusy} className="desk-primary" pending={loading} pendingLabel="Signing in…">
            Sign in with password
          </PendingButton>
          <p className="staff-login-divider">or</p>
          <PendingButton className="workspace-button" disabled={loading} pending={passkeyBusy}
            pendingLabel="Waiting for passkey…" onClick={signInWithPasskey}>
            Sign in with a passkey
          </PendingButton>
        </form>
      </div>
    </main>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  minWidth: 0,
  padding: '10px 12px',
  fontSize: 14,
  border: '1px solid var(--field-border)',
  borderRadius: 8,
  color: 'var(--text)',
  fontFamily: 'inherit',
  background: 'var(--bg-surface)',
};
