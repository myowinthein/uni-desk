'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { DeskShell } from '@/app/components/DeskShell';
import { RouteLoading } from '@/app/components/RouteLoading';
import { StaffWorkspaceNavigation } from './staff/staff-workspace-navigation';
import type { StaffSection } from '@/lib/workspace/staff-contracts';
import { StudentEntryShell } from './student-entry-shell';
import { staffWorkspaceLocation, type StudentViewReturn } from './workspace-navigation';
import { StaffSectionLoading, StudentSectionLoading } from './workspace-view-loading';

export default function Loading() {
  const pathname = usePathname();
  if (pathname !== '/workspace' && pathname !== '/workspace/staff') return <RouteLoading fullPage>Loading workspace…</RouteLoading>;
  return <Suspense fallback={pathname === '/workspace/staff' ? <StaffEntryLoading section="dashboard" chat={null} />
    : <StudentEntryShell><StudentSectionLoading profile={false} /></StudentEntryShell>}>
    <WorkspaceLoading staff={pathname === '/workspace/staff'} />
  </Suspense>;
}

function StaffEntryLoading({ section, chat, studentReturn }: { section: StaffSection; chat: string | null; studentReturn?: StudentViewReturn }) {
  return <DeskShell staff navigation={<StaffWorkspaceNavigation section={section} chat={chat} studentReturn={studentReturn} loading />}
    sidebar={section === 'chats' && <ChatSidebar sessions={[]} sessionId={null} staff loading showLoadingStatus={false}
      onSwitchSession={() => {}} />}>
    <StaffSectionLoading section={section} />
  </DeskShell>;
}

function WorkspaceLoading({ staff }: { staff: boolean }) {
  const params = useSearchParams();

  if (staff) {
    const { section, chat, studentReturn } = staffWorkspaceLocation(params);
    return <StaffEntryLoading section={section} chat={chat} studentReturn={studentReturn} />;
  }

  const profile = params.get('view') === 'profile';
  return <StudentEntryShell profile={profile} student={params.get('student') ?? undefined} chat={params.get('chat')}>
    <StudentSectionLoading profile={profile} />
  </StudentEntryShell>;
}
