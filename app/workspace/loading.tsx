'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { DeskShell } from '@/app/components/DeskShell';
import { RouteLoading } from '@/app/components/RouteLoading';
import { StaffWorkspaceNavigation } from './staff/staff-workspace-navigation';
import type { StaffSection } from '@/lib/workspace/staff-contracts';
import { StudentEntryShell } from './student-entry-shell';
import { staffWorkspaceLocation } from './workspace-navigation';
import { StaffSectionLoading, StudentSectionLoading } from './workspace-view-loading';

export default function Loading() {
  const pathname = usePathname();
  if (pathname !== '/workspace' && pathname !== '/workspace/staff') return <RouteLoading fullPage>Loading workspace…</RouteLoading>;
  return <Suspense fallback={pathname === '/workspace/staff' ? <StaffEntryLoading section="dashboard" chat={null} />
    : <StudentEntryShell><StudentSectionLoading profile={false} /></StudentEntryShell>}>
    <WorkspaceLoading staff={pathname === '/workspace/staff'} />
  </Suspense>;
}

function StaffEntryLoading({ section, chat }: { section: StaffSection; chat: string | null }) {
  return <DeskShell staff navigation={<StaffWorkspaceNavigation section={section} chat={chat} loading />}
    sidebar={section === 'chats' && <ChatSidebar sessions={[]} sessionId={null} staff loading showLoadingStatus={false}
      onSwitchSession={() => {}} />}>
    <StaffSectionLoading section={section} />
  </DeskShell>;
}

function WorkspaceLoading({ staff }: { staff: boolean }) {
  const params = useSearchParams();

  if (staff) {
    const { section, chat } = staffWorkspaceLocation(params);
    return <StaffEntryLoading section={section} chat={chat} />;
  }

  const profile = params.get('view') === 'profile';
  return <StudentEntryShell profile={profile} student={params.get('student') ?? undefined} chat={params.get('chat')}>
    <StudentSectionLoading profile={profile} />
  </StudentEntryShell>;
}
