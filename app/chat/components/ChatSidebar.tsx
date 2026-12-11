'use client';

import { useEffect, useState } from 'react';
import { displayChatTitle, UNTITLED_CHAT } from '@/lib/chat-title';
import { formatRelativeTime } from '@/lib/format';
import type { SessionRow } from '../constants';
import type { SessionMode } from '@/lib/types';
import { WORKSPACE_CHAT_SEARCH_MAX_LENGTH, type WorkspaceMessageMatch } from '@/lib/workspace/contracts';
import { ConversationSidebar } from '@/app/components/ConversationSidebar';
import { fieldExamples } from '@/app/components/field-examples';
import { SpinnerIcon } from './SpinnerIcon';

const modeLabel: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

type SidebarSession = SessionRow & { preview?: string | null; studentId?: string; studentName?: string };
type MessageSearch = { query: string; matches: WorkspaceMessageMatch[] } | { query: string; failed: true };

interface ChatSidebarProps {
  sessions: SidebarSession[];
  sessionId: string | null;
  name?: string | null;
  loading?: boolean;
  showLoadingStatus?: boolean;
  newChatDisabled?: boolean;
  staff?: boolean;
  studentNames?: Record<string, string>;
  home?: string;
  onNewChat?: () => void;
  onSearchMessages?: (query: string, signal: AbortSignal) => Promise<WorkspaceMessageMatch[]>;
  onSwitchSession: (id: string, messageId?: string) => void;
}

export function ChatSidebar({
  sessions, sessionId, name, loading = false, showLoadingStatus = true, newChatDisabled = false, staff = false,
  studentNames, home, onNewChat, onSearchMessages, onSwitchSession,
}: ChatSidebarProps) {
  const [query, setQuery] = useState('');
  const [studentFilter, setStudentFilter] = useState('');
  const [search, setSearch] = useState<MessageSearch>();
  const [retry, setRetry] = useState(0);
  const students = Object.entries(studentNames ?? {});
  const canFilterStudents = students.length > 1;
  const filteredStudent = canFilterStudents && students.some(([id]) => id === studentFilter) ? studentFilter : '';
  const showStudentNames = canFilterStudents && !filteredStudent;
  const term = query.trim();
  const keyword = term.toLowerCase();

  useEffect(() => {
    if (!term || !onSearchMessages) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void onSearchMessages(term, controller.signal).then(
        matches => { if (!controller.signal.aborted) setSearch({ query: term, matches }); },
        () => { if (!controller.signal.aborted) setSearch({ query: term, failed: true }); },
      );
    }, 350);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [term, onSearchMessages, retry]);

  const current = search?.query === term ? search : undefined;
  const searching = Boolean(term && onSearchMessages && !current);
  const failed = current && 'failed' in current;
  const messageMatches = new Map(current && 'matches' in current ? current.matches.map(match => [match.chatId, match]) : []);
  const matches = sessions.filter(({ studentId }) => !filteredStudent || studentId === filteredStudent)
    .map(session => ({ ...session, title: displayChatTitle(session.title || UNTITLED_CHAT) }))
    .filter(({ id, title, studentName }) => !keyword || title.toLowerCase().includes(keyword)
      || (staff && studentName?.toLowerCase().includes(keyword)) || messageMatches.has(id));
  return (
    <ConversationSidebar title={name ?? 'Chats'} home={home} onNewChat={onNewChat} newChatDisabled={loading || newChatDisabled}>
      {(closeCompact) => <>
        <div className="chat-sidebar-tools">
          <div className="chat-sidebar-list-heading">
            <p className="chat-sidebar-heading">{staff ? 'Chat inbox' : 'Your chats'}</p>
            {canFilterStudents && <label className="desk-scope chat-sidebar-student-filter">
              <span className="sr-only">Filter chats by student</span>
              <span className="desk-scope-select">
                <select value={filteredStudent} onChange={event => setStudentFilter(event.target.value)}>
                  <option value="">All students</option>
                  {students.map(([id, student], index) => <option key={id} value={id}>
                    {students.some(([otherId, name]) => otherId !== id && name === student) ? `${student} (Student ${index + 1})` : student}
                  </option>)}
                </select>
              </span>
            </label>}
          </div>
          {home && name && <p className="chat-sidebar-name">{name}</p>}
          {(sessions.length > 0 || query) && <input type="search" className="chat-sidebar-search"
            aria-label="Search chats" placeholder={fieldExamples.chatSearch} value={query}
            maxLength={WORKSPACE_CHAT_SEARCH_MAX_LENGTH}
            onChange={event => {
              if (event.target.value.trim() !== term) setSearch(undefined);
              setQuery(event.target.value);
            }} />}
        </div>
        <div className="chat-sidebar-scroll">
          {loading && showLoadingStatus && !sessions.length && <p className="chat-sidebar-empty" role="status"><SpinnerIcon /> Loading chats…</p>}
          {searching && <p className="chat-sidebar-empty" role="status"><SpinnerIcon /> Searching messages…</p>}
          {failed && <div className="chat-sidebar-search-error">
            <p className="chat-sidebar-empty" role="status">Couldn’t search messages.</p>
            <button type="button" className="workspace-button" onClick={() => {
              setSearch(undefined);
              setRetry(value => value + 1);
            }}>Retry search</button>
          </div>}
          {!loading && !searching && !failed && !matches.length &&
            <p className="chat-sidebar-empty" role={term || filteredStudent ? 'status' : undefined}>{term ? 'No matching chats.' : 'No chats yet.'}</p>}
          <ul className="chat-sidebar-list">
            {matches.map(session => {
              const match = messageMatches.get(session.id);
              const preview = match?.excerpt ?? session.preview;
              const studentName = showStudentNames ? session.studentName : undefined;
              return <li key={session.id}>
                <button type="button" className="sidebar-session-action chat-sidebar-item"
                  aria-current={sessionId === session.id ? 'page' : undefined}
                  onClick={() => { closeCompact(); onSwitchSession(session.id, match?.messageId); }}>
                  <strong>{session.title}</strong>
                  {preview && <span className="chat-sidebar-preview" data-match={Boolean(match) || undefined}>{preview}</span>}
                  <span className="chat-sidebar-meta" data-student={Boolean(studentName) || undefined}>
                    {studentName && <span className="chat-sidebar-student" title={studentName} dir="auto">{studentName}</span>}
                    <span className="chat-sidebar-mode" data-mode={session.mode}>
                      <span className="chat-sidebar-mode-dot" aria-hidden="true" />{modeLabel[session.mode]}
                    </span>
                    <time dateTime={session.lastActiveAt}>{formatRelativeTime(session.lastActiveAt)}</time>
                  </span>
                </button>
              </li>;
            })}
          </ul>
        </div>
      </>}
    </ConversationSidebar>
  );
}
