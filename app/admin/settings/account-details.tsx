'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { MAX_ADMIN_PASSWORD_LENGTH, MAX_ADMIN_USERNAME_LENGTH, MIN_ADMIN_PASSWORD_LENGTH } from '@/lib/admin-account-policy';

type Action = 'username' | 'password' | 'sessions';
type Field = 'username' | 'currentPassword' | 'newPassword' | 'confirmPassword';
const actions = {
  username: { title: 'Username', button: 'Change username', pending: 'Saving username…' },
  password: { title: 'Password', button: 'Change password', pending: 'Saving password…' },
  sessions: { title: 'Sessions', button: 'Sign out other sessions', pending: 'Signing out…' },
};

export function AccountDetails({ username, loadError, onRetry, onSave, passkeys }: {
  username?: string; loadError: boolean; onRetry: () => void; onSave: (username: string) => void; passkeys: ReactNode;
}) {
  const showToast = useToast();
  const [draftUsername, setDraftUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [editor, setEditor] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; expired?: boolean }>();
  const opener = useRef<HTMLButtonElement | null>(null);
  const sessionConfirmationId = useId();
  const sessionConfirmationOpen = editor === 'sessions';
  const sessionConfirmation = useAnchoredPopover<HTMLFormElement>(opener, sessionConfirmationOpen, 'end', busy ? 'pending' : error?.message);
  const cancelSessionConfirmation = useRef<HTMLButtonElement>(null);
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
    if (!sessionConfirmationOpen || busy) return;
    cancelSessionConfirmation.current?.focus({ preventScroll: true });
    function closeOutside(event: PointerEvent) {
      const target = event.target as Node;
      if (!opener.current?.contains(target) && !sessionConfirmation.current?.contains(target)) setEditor(null);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [busy, sessionConfirmation, sessionConfirmationOpen]);

  function closeSessionConfirmation() {
    setEditor(null);
    opener.current?.focus({ preventScroll: true });
  }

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
    if (action !== 'sessions' && !validation.validateForm(event.currentTarget)) return;
    setBusy(true);
    try {
      const response = await fetch('/api/admin/account', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'username' ? { username: draftUsername } : {}),
          ...(action === 'password' ? { currentPassword, newPassword, confirmPassword } : {}),
        }),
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
      onSave(result.username);
      setDraftUsername(result.username);
      clearSecrets(); setEditor(null);
      showToast(action === 'sessions' ? 'Other sessions signed out. You’re still signed in.'
        : action === 'username' ? 'Username updated. Other sessions signed out.' : 'Password updated. Other sessions signed out.');
      requestAnimationFrame(() => opener.current?.focus());
    } catch {
      setError({ message: 'Could not connect. Check your connection and try again.' });
    } finally { setBusy(false); }
  }

  const errorMessage = error && <>{error.message}{error.expired && <> <Link href="/admin/login">Sign in again</Link></>}</>;

  function renderAction(action: Action) {
    if (username === undefined) return null;
    const { title, button, pending } = actions[action];
    const confirmingSessions = action === 'sessions' && sessionConfirmationOpen;
    return <section className="admin-account-section" aria-labelledby={`account-${action}-title`}
      onBlur={confirmingSessions && !busy ? event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setEditor(null);
      } : undefined}
      onKeyDown={confirmingSessions && !busy ? event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeSessionConfirmation();
        }
      } : undefined}>
      <div className="admin-account-heading">
        <div><h3 id={`account-${action}-title`}>{title}</h3>
          <p>{action === 'username' ? username : action === 'password' ? 'Use a long, unique password.' : 'Your current session stays signed in.'}</p>
        </div>
        <button type="button" className="staff-button" disabled={busy}
          aria-haspopup={action === 'password' ? 'dialog' : undefined}
          aria-expanded={action === 'password' ? undefined : editor === action}
          aria-controls={confirmingSessions ? sessionConfirmationId : action === 'username' && editor === action ? 'account-username-form' : undefined}
          onClick={event => open(action, event.currentTarget)}>
          {editor === action && action === 'username' ? 'Cancel' : button}
        </button>
      </div>
      {editor === action && action === 'username' && <form id="account-username-form" className="workspace-form admin-account-form" onSubmit={save} noValidate>
        <div className="form-field">
          <label>New username
            <input className="desk-key-field" autoComplete="username" value={draftUsername} disabled={busy} required
              placeholder={fieldExamples.username}
              {...validation.fieldProps('username', setDraftUsername, 'admin-username-hint')} />
          </label>
          <FieldError {...validation.fieldError('username')} />
          <span className="admin-account-hint" id="admin-username-hint">Up to {MAX_ADMIN_USERNAME_LENGTH} characters.</span>
        </div>
        <p className="admin-account-hint">Saving will also sign out your other sessions.</p>
        {errorMessage && <p role="alert" className="workspace-error">{errorMessage}</p>}
        <PendingButton type="submit" className="staff-button" disabled={unchanged} pending={busy} pendingLabel={pending}>
          Save username
        </PendingButton>
      </form>}
      {editor === action && action === 'password' && <ConfirmationDialog title="Change password"
        description="Saving a new password signs out your other sessions." confirmLabel="Save password" confirmTone="primary"
        pendingLabel={pending} pending={busy} confirmDisabled={unchanged} error={errorMessage} fallbackFocus={opener}
        onCancel={() => { clearSecrets(); setEditor(null); }} onConfirm={save}>
        <div className="form-field">
          <label>Current password
            <input className="desk-key-field" type="password" autoComplete="current-password" value={currentPassword} disabled={busy} required
              placeholder={fieldExamples.currentPassword}
              {...validation.fieldProps('currentPassword', setCurrentPassword)} />
          </label>
          <FieldError {...validation.fieldError('currentPassword')} />
        </div>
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
      </ConfirmationDialog>}
      {confirmingSessions && <form id={sessionConfirmationId} ref={sessionConfirmation} className="admin-session-popover"
        aria-labelledby={`${sessionConfirmationId}-title`} aria-describedby={`${sessionConfirmationId}-description`}
        onSubmit={save}>
        <p id={`${sessionConfirmationId}-title`}><strong>Sign out other sessions?</strong></p>
        <p id={`${sessionConfirmationId}-description`}>Other browsers and devices will need to sign in again.</p>
        {errorMessage && <p role="alert" className="workspace-error">{errorMessage}</p>}
        <div className="workspace-actions">
          <button ref={cancelSessionConfirmation} type="button" className="workspace-button" disabled={busy}
            onClick={closeSessionConfirmation}>Cancel</button>
          <PendingButton type="submit" className="workspace-button workspace-danger" pending={busy} pendingLabel={pending}>
            Sign out
          </PendingButton>
        </div>
      </form>}
    </section>;
  }

  return <div className="admin-account-details">
    {loadError && <p role="alert" className="workspace-error">Could not load account details.{' '}
      <button type="button" className="staff-button" onClick={onRetry}>Retry</button>
    </p>}
    {renderAction('username')}
    {renderAction('password')}
    {passkeys}
    {renderAction('sessions')}
  </div>;
}
