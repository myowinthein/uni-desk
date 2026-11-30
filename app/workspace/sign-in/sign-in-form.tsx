'use client';

import { useState } from 'react';

export function WorkspaceSignIn({ expired }: { expired: boolean }) {
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(expired ? 'This sign-in link has expired or been used. Request a new one below.' : '');

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setSent(false);
    setError('');
    try {
      const response = await fetch('/api/workspace/auth/sign-in/magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      if (response.status === 429) setError('You’ve requested several links. Wait a moment and try again.');
      else if (!response.ok) setError('Could not send a sign-in link. Try again.');
      else setSent(true);
    } catch {
      setError('Could not connect. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="workspace-form" onSubmit={signIn}>
      <label htmlFor="workspace-email">Email address</label>
      <input id="workspace-email" type="email" autoComplete="email" required maxLength={254}
        value={email} onChange={(event) => setEmail(event.target.value)} />
      <button type="submit" className="desk-primary" disabled={pending}>
        {pending ? 'Sending…' : sent ? 'Send another link' : 'Email me a sign-in link'}
      </button>
      <p role="status">{sent && 'Check your inbox. Open the link in the browser where you want to sign in.'}</p>
      {error && <p className="workspace-error" role="alert">{error}</p>}
    </form>
  );
}
