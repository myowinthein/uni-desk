'use client';

import { useState, type ReactNode } from 'react';
import { displayChatTitle, UNTITLED_CHAT } from '@/lib/chat-title';
import { formatRelativeTime } from '@/lib/format';
import type { SessionRow } from '../constants';
import type { SessionMode } from '@/lib/types';
import { ConversationSidebar } from '@/app/components/ConversationSidebar';
import { fieldExamples } from '@/app/components/field-examples';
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
  showLoadingStatus?: boolean;
  newChatDisabled?: boolean;
  staff?: boolean;
  home?: string;
  feedback?: ReactNode;
  onNewChat?: () => void;
  onSwitchSession: (id: string) => void;
}

export function ChatSidebar({
  sessions, sessionId, name, loading = false, showLoadingStatus = true, newChatDisabled = false, staff = false, home, feedback, onNewChat, onSwitchSession,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const matches = sessions.map(session => ({ ...session, title: displayChatTitle(session.title || UNTITLED_CHAT) }))
    .filter(({ title, preview, studentName }) =>
      !query.trim() || `${title} ${studentName ?? ''} ${preview ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <ConversationSidebar title={name ?? 'Chats'} home={home}>
      {(closeCompact) => <>
        <div className="chat-sidebar-tools">
          <p className="chat-sidebar-heading">{staff ? 'Chat inbox' : 'Your chats'}</p>
          {home && name && <p className="chat-sidebar-name">{name}</p>}
          {onNewChat && <button type="button" className="chat-sidebar-new" disabled={loading || newChatDisabled}
            onClick={() => { closeCompact(); onNewChat(); }}>
            + New chat
          </button>}
          {(sessions.length > 0 || query) && <input type="search" className="chat-sidebar-search"
            aria-label="Search chats" placeholder={fieldExamples.chatSearch} value={query}
            onChange={event => setQuery(event.target.value)} />}
          {feedback}
        </div>
        <div className="chat-sidebar-scroll">
          {loading && showLoadingStatus && !sessions.length && <p className="chat-sidebar-empty" role="status"><SpinnerIcon /> Loading chats…</p>}
          {!loading && !matches.length && <p className="chat-sidebar-empty">{sessions.length ? 'No matching chats.' : 'No chats yet.'}</p>}
          <ul className="chat-sidebar-list">
            {matches.map(session => <li key={session.id}>
              <button type="button" className="sidebar-session-action chat-sidebar-item"
                aria-current={sessionId === session.id ? 'page' : undefined}
                onClick={() => { closeCompact(); onSwitchSession(session.id); }}>
                <strong>{session.title}</strong>
                {session.preview && <span className="chat-sidebar-preview">{session.preview}</span>}
                <span className="chat-sidebar-meta" data-student={Boolean(session.studentName) || undefined}>
                  {session.studentName && <span className="chat-sidebar-student" title={session.studentName}>{session.studentName}</span>}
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
