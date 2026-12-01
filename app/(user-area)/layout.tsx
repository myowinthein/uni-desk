'use client';

import { usePathname, useRouter } from 'next/navigation';
import { UserAreaProvider, useUserArea } from './UserAreaContext';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { DeskShell } from '@/app/components/DeskShell';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { GuestLifetime } from './guest-lifetime';

function Shell({ children }: { children: React.ReactNode }) {
  const { sessions, sessionsLoaded, activeSessionId, lead, setPendingSession, lifetime, expired } = useUserArea();
  const router = useRouter();
  const pathname = usePathname();
  const isChat = pathname === '/chat';

  function openChat(id: string) {
    setPendingSession(id);
    if (!isChat) router.push('/chat');
  }

  return (
    <DeskShell sidebar={!expired && <ChatSidebar
      sessions={sessions} sessionId={isChat ? activeSessionId : null} name={lead?.name}
      loading={!sessionsLoaded} onNewChat={() => openChat('new')} onSwitchSession={openChat}
    />} navigation={<DeskNavigation home="/" session={lifetime ? <GuestLifetime /> : undefined} links={[
      { href: '/chat', label: 'Chat', current: isChat },
      { href: '/profile', label: 'Profile', current: pathname === '/profile' },
      { href: '/workspace', label: 'Education Workspace' },
    ]} />}>
      {expired ? <main className="workspace-content"><h1>Guest session ended</h1><p>Start a new session to keep trying Uni Desk.</p></main> : children}
    </DeskShell>
  );
}

export default function UserAreaLayout({ children }: { children: React.ReactNode }) {
  return <UserAreaProvider><Shell>{children}</Shell></UserAreaProvider>;
}
