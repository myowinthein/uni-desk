'use client';

import { useState } from 'react';
import { formatRelativeTime } from '@/lib/format';
import type { SessionRow } from '../constants';
import type { SessionMode } from '@/lib/types';
import { ConversationSidebar } from '@/app/components/ConversationSidebar';
import { PendingButton } from '@/app/components/PendingButton';
import { SpinnerIcon } from './SpinnerIcon';

const modeLabel: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

type SidebarSession = SessionRow & { preview?: string | null; studentName?: string };

interface ChatSidebarProps {
  sessions: SidebarSession[];
  sessionId: string | null;
  name?: string | null;
  loading?: boolean;
  creating?: boolean;
  newChatDisabled?: boolean;
  staff?: boolean;
  home?: string;
  onNewChat?: () => void;
  onSwitchSession: (id: string) => void;
}

export function ChatSidebar({
  sessions, sessionId, name, loading = false, creating = false, newChatDisabled = false, staff = false, home, onNewChat, onSwitchSession,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const matches = sessions.filter(({ title, preview, studentName }) =>
    !query.trim() || `${title} ${studentName ?? ''} ${preview ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <ConversationSidebar title={name ?? 'Chats'} home={home}>
      {(closeCompact) => <>
        <div className="chat-sidebar-tools">
          <p className="chat-sidebar-heading">{staff ? 'Conversation inbox' : 'Your conversations'}</p>
          {home && name && <p className="chat-sidebar-name">{name}</p>}
          {onNewChat && <PendingButton className="chat-sidebar-new" disabled={loading || newChatDisabled}
            pending={creating} pendingLabel="Opening chat…" onClick={() => { closeCompact(); onNewChat(); }}>
            + New chat
          </PendingButton>}
          {(sessions.length > 5 || query) && <input type="search" className="chat-sidebar-search"
            aria-label="Search conversations" placeholder="Search conversations" value={query}
            onChange={event => setQuery(event.target.value)} />}
        </div>
        <div className="chat-sidebar-scroll">
          {loading && !sessions.length && <p className="chat-sidebar-empty" role="status"><SpinnerIcon /> Loading conversations…</p>}
          {!loading && !matches.length && <p className="chat-sidebar-empty">{query ? 'No matching conversations.' : staff ? 'No conversations yet.' : 'Your chats will appear here.'}</p>}
          <ul className="chat-sidebar-list">
            {matches.map(session => <li key={session.id}>
              <button type="button" className="sidebar-session-action chat-sidebar-item"
                aria-current={sessionId === session.id ? 'page' : undefined}
                onClick={() => { closeCompact(); onSwitchSession(session.id); }}>
                <strong>{session.title || 'New conversation'}</strong>
                {session.studentName && <span className="chat-sidebar-student">{session.studentName}</span>}
                {session.preview && <span className="chat-sidebar-preview">{session.preview}</span>}
                <span className="chat-sidebar-meta">
                  <span className="chat-sidebar-mode" data-mode={session.mode}>
                    <span className="chat-sidebar-mode-dot" aria-hidden="true" />{modeLabel[session.mode]}
                  </span>
                  <time dateTime={session.lastActiveAt}>{formatRelativeTime(session.lastActiveAt)}</time>
                </span>
              </button>
            </li>)}
          </ul>
        </div>
      </>}
    </ConversationSidebar>
  );
}
