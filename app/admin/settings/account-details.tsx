'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { MAX_ADMIN_PASSWORD_LENGTH, MAX_ADMIN_USERNAME_LENGTH, MIN_ADMIN_PASSWORD_LENGTH } from '@/lib/admin-account-policy';

type Action = 'username' | 'password' | 'sessions';
type Field = 'username' | 'currentPassword' | 'newPassword' | 'confirmPassword';
const actions = {
  username: { title: 'Username', button: 'Change username', pending: 'Saving username…' },
  password: { title: 'Password', button: 'Change password', pending: 'Saving password…' },
  sessions: { title: 'Sessions', button: 'Sign out other sessions', pending: 'Signing out other sessions…' },
};

export function AccountDetails({ passkeys }: { passkeys: ReactNode }) {
  const showToast = useToast();
  const [username, setUsername] = useState<string>();
  const [draftUsername, setDraftUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [editor, setEditor] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; expired?: boolean }>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const opener = useRef<HTMLButtonElement | null>(null);
  const trimmedUsername = draftUsername.trim();
  const passwordLength = Array.from(newPassword).length;
  const unchanged = editor === 'username' ? trimmedUsername === username
    : editor === 'password' && (!newPassword || newPassword === currentPassword);
  const validation = useFieldValidation<Field>({
    username: !trimmedUsername ? 'Enter a username.'
      : Array.from(trimmedUsername).length > MAX_ADMIN_USERNAME_LENGTH || /[\u0000-\u001f\u007f]/.test(trimmedUsername)
        ? `Use a username of 1–${MAX_ADMIN_USERNAME_LENGTH} characters.` : undefined,
    currentPassword: currentPassword ? undefined : 'Enter your current password.',
    newPassword: passwordLength < MIN_ADMIN_PASSWORD_LENGTH || passwordLength > MAX_ADMIN_PASSWORD_LENGTH
      ? `Use ${MIN_ADMIN_PASSWORD_LENGTH}–${MAX_ADMIN_PASSWORD_LENGTH} characters for your new password.`
      : newPassword === currentPassword ? 'Choose a different password.' : undefined,
    confirmPassword: !confirmPassword ? 'Confirm your new password.'
      : newPassword !== confirmPassword ? 'The new passwords do not match.' : undefined,
  });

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
    validation.reset();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy || unchanged) return;
    const action = editor;
    setError(undefined);
    if (!validation.validateForm(event.currentTarget)) return;
    setBusy(true);
    try {
      const response = await fetch('/api/admin/account', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, currentPassword, ...(action === 'username' ? { username: draftUsername } : {}),
          ...(action === 'password' ? { newPassword, confirmPassword } : {}) }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const field = result?.field;
        const message = result?.error ?? 'Could not update your account. Try again.';
        if (field === 'username' || field === 'currentPassword' || field === 'newPassword' || field === 'confirmPassword') {
          validation.showFieldError(field, message);
        } else setError({ message, expired: response.status === 401 });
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

  const passwordField = <div className="form-field">
    <label>Current password
      <input className="desk-key-field" type="password" autoComplete="current-password" value={currentPassword} disabled={busy} required
        placeholder={fieldExamples.currentPassword}
        {...validation.fieldProps('currentPassword', setCurrentPassword)} />
    </label>
    <FieldError {...validation.fieldError('currentPassword')} />
  </div>;
  const errorMessage = error && <>{error.message}{error.expired && <> <Link href="/admin/login">Sign in again</Link></>}</>;

  function renderAction(action: Action) {
    if (username === undefined || loadError) return null;
    const { title, button, pending } = actions[action];
    return <section className="admin-account-section" aria-labelledby={`account-${action}-title`}>
      <div className="admin-account-heading">
        <div><h3 id={`account-${action}-title`}>{title}</h3>
          <p>{action === 'username' ? username : action === 'password' ? 'Use a long, unique password.' : 'Your current session stays signed in.'}</p>
        </div>
        <button type="button" className="staff-button" disabled={busy}
          aria-haspopup={action === 'sessions' ? 'dialog' : undefined}
          aria-expanded={action === 'sessions' ? undefined : editor === action}
          aria-controls={action !== 'sessions' && editor === action ? `account-${action}-form` : undefined}
          onClick={event => open(action, event.currentTarget)}>
          {editor === action && action !== 'sessions' ? 'Cancel' : button}
        </button>
      </div>
      {editor === action && action !== 'sessions' && <form id={`account-${action}-form`} className="workspace-form admin-account-form" onSubmit={save} noValidate>
        {action === 'username' && <div className="form-field">
          <label>New username
            <input className="desk-key-field" autoComplete="username" value={draftUsername} disabled={busy} required
              placeholder={fieldExamples.username}
              {...validation.fieldProps('username', setDraftUsername, 'admin-username-hint')} />
          </label>
          <FieldError {...validation.fieldError('username')} />
          <span className="admin-account-hint" id="admin-username-hint">Up to {MAX_ADMIN_USERNAME_LENGTH} characters.</span>
        </div>}
        {passwordField}
        {action === 'password' && <>
          <div className="form-field">
            <label>New password
              <input className="desk-key-field" type="password" autoComplete="new-password" value={newPassword} disabled={busy} required
                placeholder="Enter a new password"
                {...validation.fieldProps('newPassword', setNewPassword, 'admin-password-hint')} />
            </label>
            <FieldError {...validation.fieldError('newPassword')} />
            <span className="admin-account-hint" id="admin-password-hint">Use {MIN_ADMIN_PASSWORD_LENGTH}–{MAX_ADMIN_PASSWORD_LENGTH} characters. Spaces are welcome.</span>
          </div>
          <div className="form-field">
            <label>Confirm new password
              <input className="desk-key-field" type="password" autoComplete="new-password" value={confirmPassword} disabled={busy} required
                placeholder="Re-enter the new password"
                {...validation.fieldProps('confirmPassword', setConfirmPassword)} />
            </label>
            <FieldError {...validation.fieldError('confirmPassword')} />
          </div>
        </>}
        <p className="admin-account-hint">Saving will also sign out your other sessions.</p>
        {errorMessage && <p role="alert" className="workspace-error">{errorMessage}</p>}
        <PendingButton type="submit" className="staff-button" disabled={unchanged} pending={busy} pendingLabel={pending}>
          {action === 'username' ? 'Save username' : 'Save password'}
        </PendingButton>
      </form>}
      {editor === action && action === 'sessions' && <ConfirmationDialog title="Sign out other sessions?"
        description="Other browsers and devices will need to sign in again."
        confirmLabel={button} pendingLabel={pending} pending={busy} error={errorMessage}
        onCancel={() => { setEditor(null); clearSecrets(); setError(undefined); validation.reset(); }} onConfirm={save}>
        {passwordField}
      </ConfirmationDialog>}
    </section>;
  }

  return <div className="admin-account-details">
    {loadError ? <p role="alert" className="workspace-error">Could not load account details.{' '}
      <button type="button" className="staff-button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </p> : username === undefined && <p role="status">Loading account details…</p>}
    {renderAction('username')}
    {renderAction('password')}
    {passkeys}
    {renderAction('sessions')}
  </div>;
}
