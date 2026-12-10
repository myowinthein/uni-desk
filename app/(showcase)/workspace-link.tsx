'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type MouseEvent } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import type { WorkspaceLifetimeData } from '@/lib/workspace/contracts';
import { watchWorkspaceLifecycle } from '@/app/workspace/workspace-lifecycle';
import { clearStudentSnapshot } from '@/app/workspace/student-snapshot';
import { clearStaffSnapshot } from '@/app/workspace/staff/staff-snapshot';
import styles from './showcase.module.css';

const minuteMs = 60_000;
const workspaceHref = '/workspace/start?from=guide';
type WorkspaceStatus = { workspaceKey: string; lifetime: WorkspaceLifetimeData };

function timeLeft(status?: WorkspaceStatus | null) {
  if (!status) return 0;
  const { expiresAt, serverNow } = status.lifetime;
  return Math.max(0, Date.parse(expiresAt) - (serverNow ? Date.parse(serverNow) : Date.now()));
}

export function WorkspaceLink({ initialStatus }: { initialStatus?: WorkspaceStatus | null }) {
  const router = useRouter();
  const [isOpening, startOpening] = useTransition();
  const [minutesLeft, setMinutesLeft] = useState(() => Math.ceil(timeLeft(initialStatus) / minuteMs));

  useEffect(() => {
    let request: AbortController | undefined;
    let countdown: number | undefined;
    let workspaceKey = initialStatus?.workspaceKey;
    let verifiedAt = initialStatus === undefined ? 0 : Date.now();

    function updateCountdown(expiresAt: number) {
      const remaining = Math.max(0, expiresAt - Date.now());
      setMinutesLeft(Math.ceil(remaining / minuteMs));
      if (remaining > 0) {
        countdown = window.setTimeout(() => updateCountdown(expiresAt), remaining % minuteMs || minuteMs);
      }
    }

    async function refresh() {
      if (request) return;
      const controller = new AbortController();
      request = controller;

      try {
        const response = await fetch('/api/workspace/temporary', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const { status }: { status: WorkspaceStatus | null } = await response.json();
        if (controller.signal.aborted) return;

        window.clearTimeout(countdown);
        workspaceKey = status?.workspaceKey;
        verifiedAt = Date.now();
        updateCountdown(Date.now() + timeLeft(status));
      } catch {
        // The link still opens the workspace route if the status check fails.
      } finally {
        request = undefined;
      }
    }

    function whenVisible() {
      if (!document.hidden && Date.now() - verifiedAt >= minuteMs) void refresh();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) whenVisible();
    }

    updateCountdown(Date.now() + timeLeft(initialStatus));
    whenVisible();
    const stopWatching = watchWorkspaceLifecycle(notice => {
      if (notice?.kind === 'ended') {
        clearStudentSnapshot(notice.workspaceKey);
        clearStaffSnapshot(notice.workspaceKey);
      }
      if (!notice || (notice.kind !== 'started' && notice.workspaceKey !== workspaceKey)) return;
      request?.abort();
      window.clearTimeout(countdown);
      workspaceKey = notice.kind === 'ended' ? undefined : notice.workspaceKey;
      verifiedAt = Date.now();
      updateCountdown(Date.now() + (notice.kind === 'ended' ? 0 : timeLeft(notice)));
    });
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      request?.abort();
      stopWatching();
      window.clearTimeout(countdown);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [initialStatus]);

  function openWorkspace(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (isOpening) return;
    startOpening(() => router.push(workspaceHref));
  }

  const isResuming = minutesLeft > 0;

  return (
    <div className={styles.workspaceAction} data-resuming={isResuming}>
      <Link href={workspaceHref} prefetch={false} onClick={openWorkspace} className={`desk-primary ${styles.workspaceLink}`}
        aria-describedby={isResuming ? 'guide-workspace-note' : undefined}
        aria-disabled={isOpening || undefined} aria-busy={isOpening || undefined}>
        <span className={styles.workspaceLinkLabel}>
          {minutesLeft ? 'Resume workspace' : 'Try the demo'}
        </span>
        {isOpening && <span className={`button-progress ${styles.workspaceProgress}`}><SpinnerIcon />Opening workspace…</span>}
      </Link>
      {isResuming && (
        <p className={styles.workspaceCountdown} id="guide-workspace-note">
          <svg className={styles.workspaceClock} viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5h5" />
          </svg>
          {`${minutesLeft} min left`}
        </p>
      )}
    </div>
  );
}
