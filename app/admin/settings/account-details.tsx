'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { MAX_ADMIN_PASSWORD_LENGTH, MAX_ADMIN_USERNAME_LENGTH, MIN_ADMIN_PASSWORD_LENGTH } from '@/lib/admin-account-policy';

type Action = 'username' | 'password' | 'sessions';
type Field = 'username' | 'currentPassword' | 'newPassword' | 'confirmPassword';
const actions: { action: Action; title: string; button: string; pending: string }[] = [
  { action: 'username', title: 'Username', button: 'Change username', pending: 'Saving username…' },
  { action: 'password', title: 'Password', button: 'Change password', pending: 'Saving password…' },
  { action: 'sessions', title: 'Sessions', button: 'Sign out other sessions', pending: 'Signing out other sessions…' },
];

export function AccountDetails() {
  const showToast = useToast();
  const [username, setUsername] = useState<string>();
  const [draftUsername, setDraftUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [editor, setEditor] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: Field; expired?: boolean }>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(false);
    fetch('/api/admin/account', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || typeof result.username !== 'string') throw new Error();
        setUsername(result.username);
        setDraftUsername(result.username);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [attempt]);

  function clearSecrets() {
    setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
  }

  function open(action: Action, button: HTMLButtonElement) {
    opener.current = button;
    setEditor(current => current === action ? null : action);
    setDraftUsername(username ?? '');
    clearSecrets(); setError(undefined);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor || busy) return;
    const action = editor;
    setError(undefined);
    if (action === 'password') {
      const length = Array.from(newPassword).length;
      if (length < MIN_ADMIN_PASSWORD_LENGTH || length > MAX_ADMIN_PASSWORD_LENGTH) {
        setError({ message: `Use ${MIN_ADMIN_PASSWORD_LENGTH}–${MAX_ADMIN_PASSWORD_LENGTH} characters for your new password.`, field: 'newPassword' });
        return;
      }
      if (newPassword !== confirmPassword) {
        setError({ message: 'The new passwords do not match.', field: 'confirmPassword' });
        return;
      }
    }
    setBusy(true);
    try {
      const response = await fetch('/api/admin/account', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, currentPassword, ...(action === 'username' ? { username: draftUsername } : {}),
          ...(action === 'password' ? { newPassword, confirmPassword } : {}) }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setError({ message: result?.error ?? 'Could not update your account. Try again.', field: result?.field, expired: response.status === 401 });
        return;
      }
      setUsername(result.username);
      setDraftUsername(result.username);
      clearSecrets(); setEditor(null);
      showToast(action === 'sessions' ? 'Other sessions signed out. You’re still signed in.'
        : action === 'username' ? 'Username updated. Other sessions signed out.' : 'Password updated. Other sessions signed out.');
      requestAnimationFrame(() => opener.current?.focus());
    } catch {
      setError({ message: 'Could not connect. Check your connection and try again.' });
    } finally { setBusy(false); }
  }

  if (loadError) return <p role="alert" className="workspace-error">Could not load account details.{' '}
    <button type="button" className="staff-button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
  </p>;
  if (username === undefined) return <p role="status">Loading account details…</p>;

  function fieldError(field: Field) {
    return error?.field === field ? { 'aria-invalid': true as const, 'aria-describedby': 'admin-account-error' } : {};
  }

  return <div className="admin-account-details">
    {actions.map(({ action, title, button, pending }) => <section className="admin-account-section" key={action} aria-labelledby={`account-${action}-title`}>
      <div className="admin-account-heading">
        <div><h3 id={`account-${action}-title`}>{title}</h3>
          <p>{action === 'username' ? username : action === 'password' ? 'Use a long, unique password.' : 'Your current session stays signed in.'}</p>
        </div>
        <button type="button" className="staff-button" disabled={busy} aria-expanded={editor === action}
          aria-controls={editor === action ? `account-${action}-form` : undefined} onClick={event => open(action, event.currentTarget)}>
          {editor === action ? 'Cancel' : button}
        </button>
      </div>
      {editor === action && <form id={`account-${action}-form`} className="workspace-form admin-account-form" onSubmit={save}>
        {action === 'username' && <label>New username
          <input className="desk-key-field" autoComplete="username" value={draftUsername} disabled={busy} required
            aria-describedby={error?.field === 'username' ? 'admin-account-error' : 'admin-username-hint'}
            {...fieldError('username')} onChange={event => setDraftUsername(event.target.value)} />
          <span className="admin-account-hint" id="admin-username-hint">Up to {MAX_ADMIN_USERNAME_LENGTH} characters.</span>
        </label>}
        <label>Current password
          <input className="desk-key-field" type="password" autoComplete="current-password" value={currentPassword} disabled={busy} required
            {...fieldError('currentPassword')} onChange={event => setCurrentPassword(event.target.value)} />
        </label>
        {action === 'password' && <>
          <label>New password
            <input className="desk-key-field" type="password" autoComplete="new-password" value={newPassword} disabled={busy} required
              aria-describedby={error?.field === 'newPassword' ? 'admin-password-hint admin-account-error' : 'admin-password-hint'}
              aria-invalid={error?.field === 'newPassword' || undefined} onChange={event => setNewPassword(event.target.value)} />
            <span className="admin-account-hint" id="admin-password-hint">Use {MIN_ADMIN_PASSWORD_LENGTH}–{MAX_ADMIN_PASSWORD_LENGTH} characters. Spaces are welcome.</span>
          </label>
          <label>Confirm new password
            <input className="desk-key-field" type="password" autoComplete="new-password" value={confirmPassword} disabled={busy} required
              {...fieldError('confirmPassword')} onChange={event => setConfirmPassword(event.target.value)} />
          </label>
        </>}
        <p className="admin-account-hint">{action === 'sessions' ? 'Other browsers and devices will need to sign in again.' : 'Saving will also sign out your other sessions.'}</p>
        {error && <p role="alert" className="workspace-error" id="admin-account-error">{error.message}
          {error.expired && <> <Link href="/admin/login">Sign in again</Link></>}
        </p>}
        <PendingButton type="submit" className="staff-button" pending={busy} pendingLabel={pending}>
          {action === 'username' ? 'Save username' : action === 'password' ? 'Save password' : 'Confirm sign out'}
        </PendingButton>
      </form>}
    </section>)}
  </div>;
}
