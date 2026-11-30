'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { UserAreaProvider, useUserArea } from './UserAreaContext';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { navLinkStyle } from '@/lib/ui-styles';

function Shell({ children }: { children: React.ReactNode }) {
  const {
    sessions,
    sessionsLoaded,
    activeSessionId,
    leadSubmitted, leadName,
    setPendingSession,
  } = useUserArea();
  const router = useRouter();
  const pathname = usePathname();
  const isChat = pathname === '/chat';
  const isProfile = pathname === '/profile';

  // Lead form: full-screen, no sidebar or nav
  if (isChat && leadSubmitted === false) {
    return (
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {children}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <ChatSidebar
        sessions={sessions}
        sessionId={isChat ? activeSessionId : null}
        name={leadName}
        loading={!sessionsLoaded}
        onNewChat={() => {
          setPendingSession('new');
          if (!isChat) router.push('/chat');
        }}
        onSwitchSession={(id) => {
          setPendingSession(id);
          if (!isChat) router.push('/chat');
        }}
      />
      <div className="app-shell-content">
        <nav className="app-nav" aria-label="Student navigation">
          <Link href="/chat" className="nav-link" aria-current={isChat ? 'page' : undefined} style={navLinkStyle(isChat)}>💬 Chat</Link>
          {leadSubmitted === true && (
            <Link href="/profile" className="nav-link" aria-current={isProfile ? 'page' : undefined} style={navLinkStyle(isProfile)}>👤 Profile</Link>
          )}
          <ThemeToggle />
        </nav>
        {children}
      </div>
    </div>
  );
}

export default function UserAreaLayout({ children }: { children: React.ReactNode }) {
  return (
    <UserAreaProvider>
      <Shell>{children}</Shell>
    </UserAreaProvider>
  );
}
