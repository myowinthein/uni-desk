'use client';

import { useContext } from 'react';
import Link from 'next/link';
import { formatRelativeTime } from '@/lib/format';
import type { AdminSession } from '@/lib/group-sessions';
import { AdminWorkspaceContext, staffModeLabel } from './workspace';

function ConversationList({ sessions }: { sessions: AdminSession[] }) {
  return (
    <ul className="staff-inbox-list">
      {sessions.map((session) => (
        <li key={session.id}>
          <Link href={`/admin/sessions/${session.id}`} className="staff-inbox-row">
            <span className="staff-inbox-conversation">
              <strong>{session.title || `Conversation #${session.id.slice(0, 8)}`}</strong>
              <span>
                {session.name || 'Guest'}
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

export default function AdminDashboardPage() {
  const workspace = useContext(AdminWorkspaceContext);
  if (!workspace) return null;
  const { sessions, inboxState, refreshInbox } = workspace;
  const requested = sessions.filter(({ mode }) => mode === 'requested');
  const active = sessions.filter(({ mode }) => mode === 'human').length;
  const automatic = sessions.filter(({ mode }) => mode === 'ai').length;
  const recent = sessions.filter(({ mode }) => mode !== 'requested').slice(0, 8);

  return (
    <main className="staff-page staff-inbox">
      <header className="staff-page-heading">
        <div>
          <h1>Conversation inbox</h1>
          <p>See who needs a reply and follow conversations from the admissions desk.</p>
        </div>
      </header>

      {inboxState === 'loading' && <p role="status" className="staff-inbox-state">Loading conversations…</p>}

      {inboxState === 'error' && (
        <div className="staff-inbox-state" role="alert">
          <p>Could not refresh conversations.</p>
          <button type="button" className="staff-button" onClick={refreshInbox}>Retry</button>
        </div>
      )}

      {(inboxState === 'ready' || sessions.length > 0) && (
        <>
          <dl className="staff-inbox-counts" aria-label="Conversation status">
            <div data-waiting={requested.length > 0}><dt>Waiting for staff</dt><dd>{requested.length}</dd></div>
            <div><dt>Staff handling</dt><dd>{active}</dd></div>
            <div><dt>AI handling</dt><dd>{automatic}</dd></div>
          </dl>

          <section className="staff-inbox-section" aria-labelledby="staff-requests">
            <h2 id="staff-requests">Waiting for staff</h2>
            {requested.length
              ? <ConversationList sessions={requested} />
              : <p className="staff-inbox-state">No guests are waiting for staff.</p>}
          </section>

          <section className="staff-inbox-section" aria-labelledby="staff-recent">
            <h2 id="staff-recent">Recent conversations</h2>
            {recent.length
              ? <ConversationList sessions={recent} />
              : <p className="staff-inbox-state">Other conversations appear here as guests use the demo.</p>}
          </section>
        </>
      )}
    </main>
  );
}
