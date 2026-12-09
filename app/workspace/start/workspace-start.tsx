'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RouteLoading } from '@/app/components/RouteLoading';
import type { StudentWorkspaceSeed } from '@/lib/workspace/contracts';
import { workspaceApi } from '../client-api';
import { clearStudentSnapshot, snapshotFromSeed, storeStudentSnapshot } from '../student-snapshot';
import { announceWorkspaceLifecycle } from '../workspace-lifecycle';
import { clearStaffSnapshot } from '../staff/staff-snapshot';

export function WorkspaceStart({ configured, expired }: { configured: boolean; expired: boolean }) {
  const started = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setPending(true);
    setError('');
    try {
      const create = () => workspaceApi<{ seed?: StudentWorkspaceSeed }>('/temporary', { method: 'POST' });
      const result = await (navigator.locks ? navigator.locks.request('uni-desk-workspace', create) : create());
      if (result.seed) {
        clearStaffSnapshot();
        storeStudentSnapshot({ ...snapshotFromSeed(result.seed), justCreated: true });
        announceWorkspaceLifecycle({ kind: 'started', workspaceKey: result.seed.workspaceKey, lifetime: result.seed.lifetime });
      }
      window.location.replace('/workspace');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not create your workspace. Try again.');
      setPending(false);
    }
  }

  useEffect(() => {
    if (expired) {
      clearStudentSnapshot();
      clearStaffSnapshot();
    }
    if (!configured || expired || started.current) return;
    started.current = true;
    void start();
  }, [configured, expired]);

  if (pending || (configured && !expired && !error)) {
    return <RouteLoading fullPage>Opening your workspace…</RouteLoading>;
  }

  return (
    <main className="workspace-gate">
      <section className="workspace-card workspace-gate-card" aria-labelledby="workspace-gate-title">
        <Link href="/" className="workspace-gate-back">
          <span aria-hidden="true">←</span>
          <span className="workspace-gate-back-label">Back to Uni Desk</span>
        </Link>
        <h1 id="workspace-gate-title">{expired ? 'Workspace expired' : 'Education Workspace'}</h1>
        {configured && expired && (
          <p className="workspace-gate-summary">
            Start a new workspace with sample course data to explore the student and staff views again.
          </p>
        )}
        {!configured && (
          <p role="status">Education Workspace is temporarily unavailable. You can still <Link href="/chat">try guest chat</Link>.</p>
        )}
        {error && <p className="workspace-error" role="alert">{error}</p>}
        {configured && (
          <button type="button" className="desk-primary" onClick={() => void start()}>
            {error ? 'Try again' : 'Start a new workspace'}
          </button>
        )}
      </section>
    </main>
  );
}
