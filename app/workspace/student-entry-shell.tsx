'use client';

import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { studentWorkspaceHref } from './workspace-navigation';

export function StudentEntryShell({ profile = false, student, chat, children }: {
  profile?: boolean; student?: string; chat?: string | null; children: React.ReactNode;
}) {
  return <DeskShell sidebar={!profile && <ChatSidebar sessions={[]} sessionId={null} loading showLoadingStatus={false}
    onNewChat={() => {}} onSwitchSession={() => {}} />} navigation={<DeskNavigation home="/" workspaceSections={{ collapseOnMobile: false }} links={[
    { href: studentWorkspaceHref('chats', { student, chat }), label: 'Chat', current: !profile },
    { href: studentWorkspaceHref('profile', { student }), label: 'Profile', current: profile },
  ]} />}>{children}</DeskShell>;
}
