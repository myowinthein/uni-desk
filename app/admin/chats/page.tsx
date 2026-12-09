'use client';

import { Suspense, useContext, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PendingButton } from '@/app/components/PendingButton';
import { fieldExamples } from '@/app/components/field-examples';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useToast } from '@/app/components/ToastProvider';
import { formatRelativeTime } from '@/lib/format';
import type { AdminSession } from '@/lib/group-sessions';
import type { SessionMode } from '@/lib/types';
import { AdminWorkspaceContext, initialInboxView, staffGuestLabel, staffModeLabel } from '../workspace';

const filters = [
  ['all', 'All'],
  ['requested', 'Waiting for staff'],
  ['human', 'Staff handling'],
  ['ai', 'AI handling'],
  ['ended', 'Ended'],
] as const satisfies ReadonlyArray<readonly [SessionMode | 'all', string]>;

const PAGE_SIZE = 15;
const waitingInboxView = { ...initialInboxView, filter: 'requested' } as const;

function ConversationList({ sessions, repeatedGuestNames }: { sessions: AdminSession[]; repeatedGuestNames: ReadonlySet<string> }) {
  return (
    <ul className="staff-inbox-list">
      {sessions.map((session) => (
        <li key={session.id}>
          <Link href={`/admin/sessions/${session.id}`} className="staff-inbox-row">
            <span className="staff-inbox-conversation">
              <strong>{session.title || `Conversation #${session.id.slice(0, 8)}`}</strong>
              <span>
                {staffGuestLabel(session, repeatedGuestNames)}
                {session.lastActiveAt && ` · ${formatRelativeTime(session.lastActiveAt)}`}
              </span>
            </span>
            <span className="staff-status" data-mode={session.mode}>{staffModeLabel[session.mode]}</span>
            <span aria-hidden="true" className="staff-inbox-arrow">→</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AdminChatsPage() {
  return <Suspense fallback={<RouteLoading>Loading conversations…</RouteLoading>}><AdminChatInbox /></Suspense>;
}

function AdminChatInbox() {
  const showToast = useToast();
  const workspace = useContext(AdminWorkspaceContext);
  const waitingLink = useSearchParams()?.get('status') === 'requested';
  const [notificationMessage, setNotificationMessage] = useState('');
  const [requestingNotifications, setRequestingNotifications] = useState(false);

  const sessions = workspace?.sessions;
  const repeatedGuestNames = workspace?.repeatedGuestNames;
  const setInboxView = workspace?.setInboxView;
  const inboxView = workspace?.inboxView ?? initialInboxView;
  const { query, filter, page } = waitingLink && inboxView.filter !== 'requested' ? waitingInboxView : inboxView;

  useEffect(() => {
    if (waitingLink) setInboxView?.(waitingInboxView);
  }, [waitingLink, setInboxView]);

  const { counts, matches } = useMemo(() => {
    const counts = { all: sessions?.length ?? 0, requested: 0, human: 0, ai: 0, ended: 0 };
    const waiting: AdminSession[] = [];
    const others: AdminSession[] = [];
    const search = query.trim().toLowerCase();
    for (const session of sessions ?? []) {
      counts[session.mode] += 1;
      if (filter !== 'all' && session.mode !== filter) continue;
      if (search && ![session.title, staffGuestLabel(session, repeatedGuestNames), session.email, session.id, session.guestId]
        .some((value) => value?.toLowerCase().includes(search))) continue;
      (session.mode === 'requested' ? waiting : others).push(session);
    }
    return { counts, matches: [...waiting, ...others] };
  }, [sessions, repeatedGuestNames, filter, query]);

  if (!workspace) return null;
  const { inboxState, connection, inboxRefreshing, refreshInbox, canEnableNotifications } = workspace;
  const updateInbox = workspace.setInboxView;

  function changeFilter(next: typeof filter) {
    updateInbox({ query, filter: next, page: 1 });
    if (waitingLink && next !== 'requested') window.history.replaceState(null, '', '/admin/chats');
  }

  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  let emptyMessage = 'No conversations with this status.';
  if (query.trim()) emptyMessage = 'No conversations match your search.';
  else if (filter === 'requested') emptyMessage = 'No guests are waiting for staff.';
  else if (counts.all === 0) emptyMessage = 'No conversations yet.';

  const enableNotifications = async () => {
    setRequestingNotifications(true);
    setNotificationMessage('');
    try {
      const permission = await workspace.enableNotifications();
      if (permission === 'granted') showToast('Desktop alerts enabled.');
      else setNotificationMessage('Desktop alerts are off.');
    } finally {
      setRequestingNotifications(false);
    }
  };

  return (
    <main className="staff-page staff-inbox">
      <header className="staff-page-heading">
        <div>
          <h1>Conversation inbox</h1>
          <p className="staff-live-status" data-connection={connection} role="status">
            {connection === 'live' ? 'Live updates' : connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </p>
        </div>
        <div className="staff-page-actions">
          {canEnableNotifications && (
            <PendingButton className="staff-button" onClick={enableNotifications} pending={requestingNotifications}
              pendingLabel="Waiting for permission…">Enable desktop alerts</PendingButton>
          )}
          <PendingButton className="staff-button" onClick={refreshInbox} pending={inboxRefreshing} pendingLabel="Refreshing…">
            Refresh
          </PendingButton>
        </div>
      </header>
      <p className={notificationMessage ? 'staff-inline-status' : 'sr-only'} role="status">{notificationMessage}</p>

      {inboxState === 'loading' && <p role="status" className="staff-inbox-state">Loading conversations…</p>}
      {inboxState === 'error' && (
        <p role="alert" className="staff-inbox-state">Could not refresh conversations. Use Refresh to try again.</p>
      )}

      {(inboxState === 'ready' || counts.all > 0) && (
        <>
          <div className="staff-inbox-counts" role="group" aria-label="Filter by conversation status">
            {filters.map(([key, label]) => (
              <button type="button" key={key} aria-pressed={filter === key}
                data-waiting={key === 'requested' && counts.requested > 0}
                onClick={() => changeFilter(key)}
              >
                <span>{label}</span><strong>{counts[key]}</strong>
              </button>
            ))}
          </div>

          <section className="staff-inbox-section" aria-labelledby="staff-conversations">
            <div className="staff-inbox-list-heading">
              <h2 id="staff-conversations">Conversations</h2>
              <input
                type="search"
                aria-label="Search conversations"
                placeholder={fieldExamples.chatSearch}
                value={query}
                onChange={(event) => updateInbox({ query: event.target.value, filter, page: 1 })}
              />
            </div>
            {matches.length > 0 ? (
              <>
                <ConversationList sessions={matches.slice(start, start + PAGE_SIZE)} repeatedGuestNames={workspace.repeatedGuestNames} />
                {pages > 1 && (
                  <div className="staff-pagination">
                    <span>Page {currentPage} of {pages} · {matches.length} conversations</span>
                    <div className="staff-page-actions">
                      <button type="button" className="staff-button" disabled={currentPage === 1}
                        onClick={() => updateInbox({ query, filter, page: currentPage - 1 })}>Previous</button>
                      <button type="button" className="staff-button" disabled={currentPage === pages}
                        onClick={() => updateInbox({ query, filter, page: currentPage + 1 })}>Next</button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="staff-inbox-state" role="status">
                {emptyMessage}
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
