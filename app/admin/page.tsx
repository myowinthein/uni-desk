'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DeskMetricsCards, type DeskMetrics } from '@/app/components/DeskMetrics';
import { PlatformDataControls } from './platform-data-controls';
import { RouteLoading } from '@/app/components/RouteLoading';

export default function AdminDashboardPage() {
  const [data, setData] = useState<{ guest: DeskMetrics; demo: DeskMetrics | null }>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch('/api/admin/workspace-overview', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setData(await response.json());
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);

  const refresh = () => setAttempt((n) => n + 1);
  return (
    <main className="staff-page">
      <header className="staff-page-heading">
        <div><h1>Platform dashboard</h1><p>Activity from active guest sessions and school workspaces.</p></div>
        <button type="button" className="staff-button" onClick={refresh}>Refresh</button>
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
          <h2>School workspaces</h2>
          {data.demo
            ? <DeskMetricsCards metrics={data.demo} peopleLabel="Active workspaces" />
            : <p>The workspace database is unavailable.</p>}
        </section>
      </>}
      <PlatformDataControls onUpdate={refresh} />
    </main>
  );
}
