'use client';

import { useEffect, useState } from 'react';

type Metrics = {
  configured: true;
  workspaces: number;
  active: number;
  guestMessages: number;
  uploads: number;
  aiFailures: number;
  handoffs: number;
};

export default function AdminWorkspacesPage() {
  const [result, setResult] = useState<Metrics | { configured: false } | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch('/api/admin/workspace-overview', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load workspace activity');
        const data = await response.json();
        if (!controller.signal.aborted) setResult(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);

  const counts = result?.configured ? [
    ['Total workspaces', result.workspaces],
    ['Active workspaces', result.active],
    ['Student messages', result.guestMessages],
    ['Source uploads', result.uploads],
    ['AI failures', result.aiFailures],
    ['Staff handoffs', result.handoffs],
  ] as const : [];

  return (
    <main className="staff-page">
      <header className="staff-page-heading">
        <div>
          <h1>Demo Workspaces</h1>
          <p>Activity covers the last seven days. Total workspaces includes all time.</p>
        </div>
        {result?.configured && <button type="button" className="staff-button" onClick={() => setAttempt(attempt + 1)}>Refresh</button>}
      </header>
      {error && <div className="staff-inbox-state" role="alert">
        <p>Could not load workspace activity.</p>
        <button type="button" className="staff-button" onClick={() => setAttempt(attempt + 1)}>Retry</button>
      </div>}
      {!result && !error && <p className="staff-inbox-state" role="status">Loading workspace activity…</p>}
      {result?.configured === false && <p className="staff-inbox-state">The workspace database has not been configured.</p>}
      {result?.configured && (
        <dl className="staff-workspace-counts">
          {counts.map(([label, count]) => (
            <div key={label}><dt>{label}</dt><dd>{count.toLocaleString()}</dd></div>
          ))}
        </dl>
      )}
    </main>
  );
}
