'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RouteLoading } from '@/app/components/RouteLoading';
import type { StudentWorkspaceSeed } from '@/lib/workspace/contracts';
import { workspaceApi } from '../client-api';
import { clearStudentSnapshot, snapshotFromSeed, storeStudentSnapshot } from '../student-snapshot';
import { announceWorkspaceLifecycle } from '../workspace-lifecycle';
import { clearStaffSnapshot } from '../staff/staff-snapshot';
import { WorkspaceFeedback } from '../workspace-feedback';

export function WorkspaceStart({ configured, expired, startAutomatically }: {
  configured: boolean;
  expired: boolean;
  startAutomatically: boolean;
}) {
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
      setError(failure instanceof Error ? failure.message : 'Couldn’t start your workspace.');
      setPending(false);
    }
  }

  useEffect(() => {
    if (expired) {
      clearStudentSnapshot();
      clearStaffSnapshot();
    }
    if (!configured || !startAutomatically || started.current) return;
    started.current = true;
    void start();
  }, [configured, expired, startAutomatically]);

  if (pending || (configured && startAutomatically && !error)) {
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
            Start a new workspace to try Student and Staff views again.
          </p>
        )}
        {!configured && (
          <p role="status">Workspace setup is unavailable right now.</p>
        )}
        <WorkspaceFeedback message={error} />
        {configured && (
          <button type="button" className="desk-primary" onClick={() => void start()}>
            {error ? 'Try again' : 'Start a new workspace'}
          </button>
        )}
      </section>
    </main>
  );
}
