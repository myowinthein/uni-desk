'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { WorkspaceData } from '@/lib/workspace/contracts';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { workspaceApi } from './client-api';

export function WorkspaceLifetime({ lifetime, onUpdate }: {
  lifetime: WorkspaceData['lifetime']; onUpdate: (lifetime: WorkspaceData['lifetime']) => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState<number | null>(null);
  const [busy, setBusy] = useState<'extend' | 'restart' | null>(null);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const expires = Date.parse(lifetime.expiresAt);
  const minutes = now === null ? null : Math.max(0, Math.ceil((expires - now) / 60000));
  const canExtend = expires < Date.parse(lifetime.maxExpiresAt);

  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= expires) {
        router.replace('/workspace/start?expired=1');
        router.refresh();
      }
    };
    tick();
    const timer = setInterval(tick, 10000);
    return () => clearInterval(timer);
  }, [expires, router]);

  async function extend() {
    if (lock.current) return;
    lock.current = true;
    setBusy('extend');
    setError('');
    try {
      const next = await workspaceApi<WorkspaceData['lifetime']>('/temporary', { method: 'PATCH' });
      onUpdate(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not extend the workspace.');
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  async function restart() {
    if (lock.current) return;
    lock.current = true;
    setBusy('restart');
    setError('');
    try {
      await workspaceApi('/temporary', { method: 'DELETE' });
      router.replace('/workspace/start');
      router.refresh();
    } catch (failure) {
      dialog.current?.close();
      setError(failure instanceof Error ? failure.message : 'Could not delete the workspace.');
      lock.current = false;
      setBusy(null);
    }
  }

  const timeLabel = minutes === null ? 'Temporary workspace'
    : minutes === 0 ? 'Less than 1 min left'
      : `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} hr ` : ''}${minutes % 60} min left`;

  return (
    <section className="workspace-session" aria-label="Temporary workspace">
      <p className="workspace-session-time">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><path d="M12 7v5h5" />
        </svg>
        {timeLabel}
      </p>
      {canExtend && <button type="button" className="workspace-button" disabled={busy !== null} onClick={() => void extend()}>
        {busy === 'extend' && <SpinnerIcon />}
        {busy === 'extend' ? 'Extending…' : 'Extend 1 hr'}
      </button>}
      <details className="workspace-session-options">
        <summary>Session options</summary>
        <div className="workspace-session-menu">
          <p>Use sample data. Access can last up to four hours. Expired data is removed during cleanup.</p>
          <button type="button" className="workspace-button" disabled={busy !== null} onClick={() => dialog.current?.showModal()}>Start fresh</button>
        </div>
      </details>
      {minutes !== null && minutes <= 10 && <span className="sr-only" role="status">
        {canExtend ? 'Your workspace expires soon. Extend it to keep testing.' : 'Your four-hour workspace limit is approaching.'}
      </span>}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      <dialog ref={dialog} className="workspace-dialog" aria-labelledby="workspace-restart-title">
        <h2 id="workspace-restart-title">Delete this workspace and start fresh?</h2>
        <p>This permanently deletes your uploaded sources, conversations, and profile.</p>
        <div className="workspace-actions">
          <button className="workspace-button" disabled={busy !== null} onClick={() => dialog.current?.close()}>Keep workspace</button>
          <button className="desk-primary" disabled={busy !== null} onClick={() => void restart()}>{busy === 'restart' ? 'Deleting…' : 'Delete and start fresh'}</button>
        </div>
      </dialog>
    </section>
  );
}
