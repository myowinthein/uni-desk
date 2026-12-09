'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DeskMetrics } from '@/app/components/DeskMetrics';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import type { ActiveWorkspace } from './workspace-switcher';
import { adminReadAborted, useAdminData } from './admin-data';

type WorkspaceRow = ActiveWorkspace & { openChats: number; waiting: number };
type PlatformActivity = { workspaces: WorkspaceRow[] | null };

const refreshIntervalMs = 30_000;

function timeUntilExpiry(expiresAt: string, now: number) {
  const minutes = Math.ceil((Date.parse(expiresAt) - now) / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

export default function AdminDashboardPage() {
  const admin = useAdminData();
  const [data, setData] = useState(() => admin.get<PlatformActivity>('dashboard'));
  const [now, setNow] = useState(0);
  const [error, setError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    async function load(force: boolean) {
      if (inFlight) return;
      inFlight = true;
      try {
        const activity = await admin.read<PlatformActivity>('dashboard', force ? 0 : refreshIntervalMs, async signal => {
          const response = await admin.request('/api/admin/workspace-overview', { signal });
          if (!response.ok) throw new Error();
          return response.json();
        });
        if (disposed) return;
        admin.set('workspace-directory', activity.workspaces ?? []);
        setData(activity);
        setNow(Date.now());
        setError(false);
      } catch (failure) {
        if (!disposed && !adminReadAborted(failure)) setError(true);
      } finally {
        inFlight = false;
        if (!disposed) setRetrying(false);
      }
    }

    function syncVisibility(force: boolean) {
      clearInterval(timer);
      if (document.hidden) return;
      setNow(Date.now());
      void load(force);
      timer = setInterval(() => {
        setNow(Date.now());
        void load(true);
      }, refreshIntervalMs);
    }

    const onVisibilityChange = () => syncVisibility(true);
    syncVisibility(attempt > 0);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [admin, attempt]);

  function retry() {
    setRetrying(true);
    setAttempt((n) => n + 1);
  }

  const workspaces = data?.workspaces
    ?.filter(workspace => Date.parse(workspace.expiresAt) > now)
    .sort((a, b) => b.waiting - a.waiting);
  const waiting = workspaces?.reduce((total, workspace) => total + workspace.waiting, 0);

  return (
    <WorkspacePage title="Platform dashboard" description="Activity across active education workspaces.">
      <section className="workspace-page-section workspace-card desk-dashboard-attention" aria-labelledby="platform-waiting">
        <h2 id="platform-waiting">Waiting for staff{waiting !== undefined && ` · ${waiting.toLocaleString()}`}</h2>
        {waiting === 0 && <p className="workspace-muted">No chats waiting for staff.</p>}
        {Boolean(waiting) && <div className="desk-dashboard-links"><Link href="#active-workspaces">View workspace queues</Link></div>}
      </section>
      <div className="workspace-page-section">
        {error && <p className="workspace-error" role="alert">Could not update platform activity.{' '}
          <PendingButton className="workspace-button" onClick={retry} pending={retrying} pendingLabel="Retrying…">Retry</PendingButton>
        </p>}
        {!data && !error && <RouteLoading>Loading platform activity…</RouteLoading>}
        {data && <DeskMetrics items={[
          ['Active workspaces', workspaces?.length ?? 'Unavailable'],
          ['Open chats', workspaces?.reduce((total, workspace) => total + workspace.openChats, 0) ?? 'Unavailable'],
        ]} />}
      </div>
      <section className="workspace-page-section" id="active-workspaces" aria-labelledby="active-workspaces-title">
        <h2 id="active-workspaces-title">Education workspaces</h2>
        {workspaces?.length ? (
          <div className="workspace-table desk-dashboard-table" role="region" aria-label="Active workspaces" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Workspace inbox</th><th scope="col">Open chats</th><th scope="col">Waiting</th><th scope="col">Expires in</th></tr></thead>
              <tbody>{workspaces.map(workspace => (
                <tr key={workspace.id}>
                  <th scope="row"><Link href={`/admin/workspaces?workspace=${encodeURIComponent(workspace.id)}&view=chats`}>{workspace.name}</Link></th>
                  <td>{workspace.openChats.toLocaleString()}</td>
                  <td>{workspace.waiting > 0 ? <span className="staff-status" data-mode="requested">{workspace.waiting.toLocaleString()}</span> : 0}</td>
                  <td><time dateTime={workspace.expiresAt} title={new Date(workspace.expiresAt).toLocaleString()}>
                    {timeUntilExpiry(workspace.expiresAt, now)}
                  </time></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : workspaces && <p className="staff-inbox-state">No active workspaces.</p>}
        {data?.workspaces === null && <p className="staff-inbox-state">Workspace activity is unavailable.</p>}
      </section>
    </WorkspacePage>
  );
}
