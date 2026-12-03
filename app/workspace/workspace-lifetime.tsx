'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { WorkspaceData } from '@/lib/workspace/contracts';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { DeskNavDisclosure } from '@/app/components/DeskNavDisclosure';
import { PendingButton } from '@/app/components/PendingButton';
import { showToastOnNextPage, useToast } from '@/app/components/ToastProvider';
import { WorkspaceRequestError, workspaceApi } from './client-api';
import { announceWorkspaceLifecycle } from './workspace-lifecycle';
import { clearStudentSnapshot } from './student-snapshot';

const minuteMs = 60_000;

export function WorkspaceLifetime({ lifetime, onUpdate, workspaceKey, studentWorkspaceKey, clientDeadline, onExpire, onEnded, onUnconfirmed }: {
  lifetime: WorkspaceData['lifetime']; onUpdate: (lifetime: WorkspaceData['lifetime']) => void;
  workspaceKey?: string;
  studentWorkspaceKey?: string; clientDeadline?: number; onExpire?: () => void; onEnded?: () => void; onUnconfirmed?: () => void;
}) {
  const router = useRouter();
  const showToast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const keepWorkspace = useRef<HTMLButtonElement>(null);
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState<'extend' | 'end' | null>(null);
  const [startAnother, setStartAnother] = useState(false);
  const lock = useRef(false);
  const dismissExtensionError = useRef<(() => void) | undefined>();
  const [error, setError] = useState('');
  const [endError, setEndError] = useState('');
  const expires = clientDeadline ?? Date.parse(lifetime.expiresAt);
  const timeLeftMs = now === null ? null : Math.max(0, expires - now);
  const minutes = timeLeftMs === null ? null : Math.ceil(timeLeftMs / minuteMs);
  const lessThanMinute = timeLeftMs !== null && timeLeftMs < minuteMs;
  const countdownTone = minutes === null || minutes > 10 ? undefined : minutes <= 2 ? 'danger' : 'warning';
  const canExtend = Date.parse(lifetime.expiresAt) < Date.parse(lifetime.maxExpiresAt);

  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= expires && !lock.current) {
        if (onExpire) { onExpire(); return; }
        router.replace('/workspace/start?expired=1');
        router.refresh();
      }
    };
    tick();
    const timer = setInterval(tick, 10000);
    const deadline = setTimeout(tick, Math.max(0, expires - Date.now()));
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      clearTimeout(deadline);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [expires, router, onExpire]);

  async function extend(close: () => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy('extend');
    dismissExtensionError.current?.();
    dismissExtensionError.current = undefined;
    setError('');
    close();
    try {
      const next = await workspaceApi<WorkspaceData['lifetime']>('/temporary', { method: 'PATCH', workspaceKey, studentWorkspaceKey });
      onUpdate(next);
      if (workspaceKey) announceWorkspaceLifecycle({ kind: 'extended', workspaceKey, lifetime: next });
      showToast('Workspace extended.');
    } catch (failure) {
      const message = failure instanceof WorkspaceRequestError ? failure.message : 'Could not extend the workspace. Try again.';
      setError(message);
      dismissExtensionError.current = showToast(message, 'error');
      onUnconfirmed?.();
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  function openEndDialog() {
    setStartAnother(false);
    setEndError('');
    dialog.current?.showModal();
    keepWorkspace.current?.focus();
  }

  async function endWorkspace() {
    if (lock.current) return;
    lock.current = true;
    setBusy('end');
    setEndError('');
    try {
      await workspaceApi('/temporary', { method: 'DELETE', workspaceKey, studentWorkspaceKey });
      onEnded?.();
      if (workspaceKey) {
        clearStudentSnapshot(workspaceKey);
        announceWorkspaceLifecycle({ kind: 'ended', workspaceKey });
      }
      if (!startAnother) showToastOnNextPage('Workspace ended.');
      window.location.replace(startAnother ? '/workspace/start' : '/');
    } catch (failure) {
      setEndError(failure instanceof Error ? failure.message : 'Could not end this workspace. Try again.');
      lock.current = false;
      setBusy(null);
      onUnconfirmed?.();
    }
  }

  const hours = Math.floor((minutes ?? 0) / 60);
  const extending = busy === 'extend';
  const remainingMinutes = (minutes ?? 0) % 60;
  const timeLabel = minutes === null ? 'Temporary workspace' : lessThanMinute ? 'Less than 1 min left'
    : `${hours ? `${hours} hr ` : ''}${remainingMinutes} min left`;
  const shortTimeLabel = minutes === null ? 'Time left' : lessThanMinute ? '<1m'
    : `${hours ? `${hours}h ` : ''}${remainingMinutes}m`;
  const clock = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M12 7v5h5" />
  </svg>;

  return (
    <section className="workspace-session" aria-label="Temporary workspace" data-countdown-tone={extending ? undefined : countdownTone}>
      <DeskNavDisclosure className="workspace-countdown" contentKey={error} disabled={extending}
        accessibleName={extending ? 'Extending workspace' : `Workspace time, ${timeLabel}${error ? ', extension failed' : ''}`}
        label={<>
          <span className="workspace-countdown-icon" aria-hidden="true">
            {extending ? <SpinnerIcon /> : error ? <span className="workspace-countdown-error">!</span> : clock}
          </span>
          <span className="workspace-countdown-label" data-extending={extending} aria-hidden="true">
            <span className="workspace-countdown-time">
              <span className="workspace-countdown-full">{timeLabel}</span>
              <span className="workspace-countdown-short">{shortTimeLabel}</span>
            </span>
            <span className="workspace-countdown-progress">Extending…</span>
          </span>
        </>}>
        {close => <>
          {canExtend && <button type="button" className="desk-nav-menu-action" disabled={busy !== null}
            onClick={() => void extend(close)}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 0-9 9m0-14v5h4m2 3v6m-3-3h6" />
            </svg>
            Extend 1 hr
          </button>}
          <button type="button" className="desk-nav-menu-action desk-nav-menu-danger" aria-haspopup="dialog"
            disabled={busy !== null} onClick={() => {
              close();
              openEndDialog();
            }}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx=".75" />
            </svg>
            End workspace
          </button>
          {error && <p className="workspace-error">{error}</p>}
        </>}
      </DeskNavDisclosure>
      <span className="sr-only" role="status">{extending && 'Extending workspace.'}</span>
      <span className="sr-only" role="status">
        {countdownTone && (canExtend ? 'Your workspace expires soon. Extend it to keep testing.' : 'Your workspace expires soon.')}
      </span>
      <dialog ref={dialog} className="workspace-dialog workspace-confirm-dialog"
        aria-labelledby="workspace-end-title" aria-describedby="workspace-end-description"
        onCancel={(event) => { if (lock.current) event.preventDefault(); }}>
        <h2 id="workspace-end-title">End this workspace?</h2>
        <p id="workspace-end-description">This permanently deletes the sources, conversations, and profiles saved in this workspace.</p>
        <label className="workspace-end-option">
          <input type="checkbox" checked={startAnother} disabled={busy !== null}
            onChange={(event) => setStartAnother(event.target.checked)} />
          Start a new workspace afterward
        </label>
        {endError && <p className="workspace-error" role="alert">{endError}</p>}
        <div className="workspace-actions">
          <button ref={keepWorkspace} type="button" className="workspace-button" disabled={busy !== null}
            onClick={() => dialog.current?.close()}>Keep workspace</button>
          <PendingButton className="workspace-button workspace-danger" disabled={busy === 'extend'} pending={busy === 'end'}
            pendingLabel="Ending workspace…" onClick={() => void endWorkspace()}>
            {startAnother ? 'End and start a new workspace' : 'End workspace'}
          </PendingButton>
        </div>
      </dialog>
    </section>
  );
}
