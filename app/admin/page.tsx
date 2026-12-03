'use client';

import Link from 'next/link';
import { useContext, useEffect, useState } from 'react';
import { DeskMetrics } from '@/app/components/DeskMetrics';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { PlatformDataControls } from './platform-data-controls';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import type { ActiveWorkspace } from './workspace-switcher';
import { adminReadAborted, useAdminData } from './admin-data';
import { AdminWorkspaceContext } from './workspace';

type WorkspaceRow = ActiveWorkspace & { openChats: number; waiting: number };
type PlatformActivity = { activeGuests: number; workspaces: WorkspaceRow[] | null };

function timeUntilExpiry(expiresAt: string, now: number) {
  const minutes = Math.ceil((Date.parse(expiresAt) - now) / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

export default function AdminDashboardPage() {
  const inbox = useContext(AdminWorkspaceContext);
  const admin = useAdminData();
  const [data, setData] = useState(() => admin.get<PlatformActivity>('dashboard'));
  const [now, setNow] = useState(0);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refreshInbox = inbox?.refreshInbox;

  useEffect(() => {
    let disposed = false;
    let inFlight = false;

    async function load() {
      if (inFlight) return;
      inFlight = true;
      try {
        const activity = await admin.read<PlatformActivity>('dashboard', attempt ? 0 : 30_000, async signal => {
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
        if (!disposed) setRefreshing(false);
      }
    }

    void load();
    const timer = setInterval(() => {
      if (!document.hidden) {
        setNow(Date.now());
        void load();
      }
    }, 30_000);
    return () => { disposed = true; clearInterval(timer); };
  }, [admin, attempt]);

  function refresh() {
    setRefreshing(true);
    setAttempt((n) => n + 1);
    refreshInbox?.();
  }

  const workspaces = data?.workspaces
    ?.filter(workspace => Date.parse(workspace.expiresAt) > now)
    .sort((a, b) => b.waiting - a.waiting);
  const guestWaiting = inbox?.waiting;
  const workspaceWaiting = workspaces?.reduce((total, workspace) => total + workspace.waiting, 0);
  const waiting = guestWaiting !== undefined && workspaceWaiting !== undefined ? guestWaiting + workspaceWaiting : undefined;

  return (
    <WorkspacePage title="Platform dashboard" description="Activity from active guest sessions and education workspaces."
      action={<PendingButton className="workspace-button" onClick={refresh} pending={refreshing} pendingLabel="Refreshing…">Refresh</PendingButton>}>
      <section className="workspace-page-section workspace-card desk-dashboard-attention" aria-labelledby="platform-waiting">
        <h2 id="platform-waiting">Waiting for staff{waiting !== undefined && ` · ${waiting.toLocaleString()}`}</h2>
        {waiting === 0 && <p className="workspace-muted">No chats waiting for staff.</p>}
        <div className="desk-dashboard-links">
          <Link href="/admin/chats?status=requested">Public demo queue{guestWaiting !== undefined && ` (${guestWaiting.toLocaleString()})`}</Link>
          {workspaceWaiting !== undefined && <Link href="#active-workspaces">Workspace queues ({workspaceWaiting.toLocaleString()})</Link>}
        </div>
        {inbox?.queueError && <p className="workspace-error" role="alert">Could not refresh the public demo queue count.</p>}
      </section>
      <div className="workspace-page-section">
        {error && <p role="alert" className="workspace-error">Could not refresh platform activity. Use Refresh to try again.</p>}
        {!data && !error && <RouteLoading>Loading platform activity…</RouteLoading>}
        {data && <DeskMetrics items={[
          ['Active workspaces', workspaces?.length ?? 'Unavailable'], ['Active guests', data.activeGuests],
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
      <PlatformDataControls onUpdate={resource => {
        if (resource === 'sessions') refreshInbox?.();
        if (resource === 'leads') admin.invalidate('leads:', true);
        if (resource === 'sources') admin.invalidate('sources', true);
      }} />
    </WorkspacePage>
  );
}
