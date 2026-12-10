'use client';

import { useEffect, useState } from 'react';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { WorkspaceFeedback } from '@/app/workspace/workspace-feedback';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import type { PlatformWorkspaceActivity } from '@/lib/workspace/platform-activity';
import { adminReadAborted, useAdminData } from './admin-data';
import { PlatformDashboard } from './platform-dashboard';

type PlatformActivity = { workspaces: PlatformWorkspaceActivity[] | null };

const refreshIntervalMs = 30_000;

export default function AdminDashboardPage() {
  const admin = useAdminData();
  const [activity, setActivity] = useState(() => admin.get<PlatformActivity>('platform-activity'));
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
        const next = await admin.read<PlatformActivity>('platform-activity', force ? 0 : refreshIntervalMs, async signal => {
          const response = await admin.request('/api/admin/workspace-overview', { signal });
          if (!response.ok) throw new Error();
          return response.json();
        });
        if (disposed) return;
        admin.set('workspace-directory', next.workspaces?.map(({ id, name, expiresAt }) => ({ id, name, expiresAt })) ?? []);
        setActivity(next);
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

  const feedback = error && <WorkspaceFeedback message={activity?.workspaces
    ? 'Couldn’t refresh. Showing the last loaded data.' : 'Could not load platform activity.'}>
    <PendingButton className="workspace-button" onClick={retry} pending={retrying} pendingLabel="Retrying…">Retry</PendingButton>
  </WorkspaceFeedback>;

  return (
    <WorkspacePage title="Platform dashboard">
      {feedback && (activity ? feedback : <div className="workspace-load-feedback">{feedback}</div>)}
      {!activity && !error && <RouteLoading>Loading platform activity…</RouteLoading>}
      {activity?.workspaces === null && <p className="staff-inbox-state">Workspace activity is unavailable.</p>}
      {activity?.workspaces && <PlatformDashboard workspaces={activity.workspaces} now={now} />}
    </WorkspacePage>
  );
}
