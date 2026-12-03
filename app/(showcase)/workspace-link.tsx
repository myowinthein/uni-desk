'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type MouseEvent } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import styles from './showcase.module.css';

const minuteMs = 60_000;

export function WorkspaceLink({ initialLifetimeMs }: { initialLifetimeMs: number }) {
  const router = useRouter();
  const [isOpening, startOpening] = useTransition();
  const [minutesLeft, setMinutesLeft] = useState(() => Math.ceil(initialLifetimeMs / minuteMs));

  useEffect(() => {
    let request: AbortController | undefined;
    let countdown: number | undefined;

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
        const { expiresInMs } = await response.json();
        if (controller.signal.aborted) return;

        window.clearTimeout(countdown);
        const lifetime = typeof expiresInMs === 'number' && Number.isFinite(expiresInMs) ? expiresInMs : 0;
        updateCountdown(Date.now() + lifetime);
      } catch {
        // The link still opens the workspace route if the status check fails.
      } finally {
        request = undefined;
      }
    }

    function whenVisible() {
      if (!document.hidden) void refresh();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) void refresh();
    }

    updateCountdown(Date.now() + initialLifetimeMs);
    void refresh();
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      request?.abort();
      window.clearTimeout(countdown);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [initialLifetimeMs]);

  function openWorkspace(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (isOpening) return;
    startOpening(() => router.push('/workspace'));
  }

  return (
    <div className={styles.workspaceAction} data-resuming={minutesLeft > 0}>
      <Link href="/workspace" onClick={openWorkspace} className={styles.workspaceLink}
        aria-describedby="guide-workspace-note" aria-disabled={isOpening || undefined} aria-busy={isOpening || undefined}>
        <span className={styles.workspaceLinkLabel}>
          {minutesLeft ? 'Resume education workspace' : 'Open an education workspace'}
        </span>
        {isOpening && <span className={`button-progress ${styles.workspaceProgress}`}><SpinnerIcon />Opening workspace…</span>}
      </Link>
      <p className={styles.formNote} id="guide-workspace-note">
        {minutesLeft ? (
          <span className={styles.workspaceCountdown}>
            <svg className={styles.workspaceClock} viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5h5" />
            </svg>
            {`${minutesLeft} min left`}
          </span>
        ) : 'Education Workspace opens without an email address. Try it for one hour, extendable up to four.'}
      </p>
    </div>
  );
}
