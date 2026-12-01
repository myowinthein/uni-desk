'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DeskMetricsCards, type DeskMetrics } from '@/app/components/DeskMetrics';
import { PlatformDataControls } from './platform-data-controls';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import type { ActiveWorkspace } from './workspace-switcher';

type WorkspaceRow = ActiveWorkspace & { openChats: number; waiting: number };

export default function AdminDashboardPage() {
  const [data, setData] = useState<{ guest: DeskMetrics; demo: DeskMetrics | null; workspaces: WorkspaceRow[] }>();
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch('/api/admin/workspace-overview', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setData(await response.json());
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [attempt]);

  function refresh() {
    setRefreshing(true);
    setAttempt((n) => n + 1);
  }
  return (
    <main className="staff-page">
      <header className="staff-page-heading">
        <div><h1>Platform dashboard</h1><p>Activity from active guest sessions and education workspaces.</p></div>
        <PendingButton className="staff-button" onClick={refresh} pending={refreshing} pendingLabel="Refreshing…">Refresh</PendingButton>
      </header>
      {error && <p role="alert" className="admin-action-error">Could not load platform activity. Use Refresh to try again.</p>}
      {!data && !error && <RouteLoading>Loading platform activity…</RouteLoading>}
      {data && <>
        <p className="staff-inline-status"><strong>{(data.guest.conversations + (data.demo?.conversations ?? 0)).toLocaleString()}</strong> active-session conversations · <strong>{(data.guest.messages + (data.demo?.messages ?? 0)).toLocaleString()}</strong> messages across the demo</p>
        <section className="staff-dashboard-section">
          <div className="workspace-heading-row"><h2>Public demo</h2><Link href="/admin/chats">Open guest chats</Link></div>
          <DeskMetricsCards metrics={data.guest} peopleLabel="Guest profiles" />
        </section>
        <section className="staff-dashboard-section">
          <h2>Education workspaces</h2>
          {data.demo
            ? <>
              <DeskMetricsCards metrics={data.demo} peopleLabel="Active workspaces" />
              {data.workspaces.length ? <div className="workspace-table" role="region" aria-label="Active education workspaces" tabIndex={0}>
                <table><thead><tr><th scope="col">Workspace</th><th scope="col">Open chats</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                  <tbody>{data.workspaces.map(workspace => <tr key={workspace.id}>
                    <th scope="row">{workspace.name}</th><td>{workspace.openChats}</td>
                    <td><span className="staff-status" data-mode={workspace.waiting ? 'requested' : 'ai'}>{workspace.waiting ? `${workspace.waiting} waiting` : 'Active'}</span></td>
                    <td><Link className="workspace-button" href={`/admin/workspaces?workspace=${encodeURIComponent(workspace.id)}`}>View workspace</Link></td>
                  </tr>)}</tbody>
                </table>
              </div> : <p className="staff-inbox-state">Active education workspaces will appear here.</p>}
            </>
            : <p>The workspace database is unavailable.</p>}
        </section>
      </>}
      <PlatformDataControls onUpdate={refresh} />
    </main>
  );
}
