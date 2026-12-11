'use client';

import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import { ChatActionIcon } from '@/app/chat/components/ChatActionIcon';

interface ConversationSidebarProps {
  title: string;
  home?: string;
  onNewChat?: () => void;
  newChatDisabled?: boolean;
  children: (closeCompact: () => void) => ReactNode;
}

export function ConversationSidebar({ title, home, onNewChat, newChatDisabled, children }: ConversationSidebarProps) {
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [compactOpen, setCompactOpen] = useState(false);
  const compactToggle = useRef<HTMLButtonElement>(null);
  const contentId = useId();

  const closeCompact = () => {
    if (!compactOpen) return;
    setCompactOpen(false);
    compactToggle.current?.focus({ preventScroll: true });
  };

  return (
    <aside
      aria-label="Chat history"
      className="conversation-sidebar"
      data-desktop-open={desktopOpen}
      data-compact-open={compactOpen}
    >
      <div className="conversation-sidebar-header">
        {home ? <Link href={home} className="conversation-sidebar-brand" onClick={closeCompact}>
          <span className="desk-mark" aria-hidden="true" /><span>Uni Desk</span>
        </Link> : <span className="conversation-sidebar-title">{title}</span>}
        <div className="conversation-sidebar-actions">
          {onNewChat && <ChatActionIcon
            className="conversation-sidebar-button conversation-sidebar-new-chat"
            label="New chat"
            disabled={newChatDisabled}
            onClick={() => { closeCompact(); onNewChat(); }}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </ChatActionIcon>}
          <ChatActionIcon
            className="conversation-sidebar-button conversation-sidebar-desktop-toggle"
            label={desktopOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            showLabelWhenExpanded
            aria-controls={contentId}
            aria-expanded={desktopOpen}
            onClick={() => setDesktopOpen((open) => !open)}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              {desktopOpen ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 18l6-6-6-6" />}
            </svg>
          </ChatActionIcon>
          <button
            ref={compactToggle}
            type="button"
            className="conversation-sidebar-button conversation-sidebar-compact-toggle"
            aria-controls={contentId}
            aria-expanded={compactOpen}
            onClick={() => setCompactOpen((open) => !open)}
          >
            Chats
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              {compactOpen ? <path d="M6 15l6-6 6 6" /> : <path d="M6 9l6 6 6-6" />}
            </svg>
          </button>
        </div>
      </div>
      <div id={contentId} className="conversation-sidebar-body">
        {children(closeCompact)}
      </div>
    </aside>
  );
}
