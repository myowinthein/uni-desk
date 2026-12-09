'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { DeskShell } from '@/app/components/DeskShell';
import { RouteLoading } from '@/app/components/RouteLoading';
import { StaffWorkspaceNavigation } from './staff/staff-workspace-navigation';
import { StudentEntryShell } from './student-entry-shell';
import { staffWorkspaceLocation } from './workspace-navigation';

export default function Loading() {
  return <Suspense fallback={<RouteLoading fullPage>Loading workspace…</RouteLoading>}>
    <WorkspaceLoading />
  </Suspense>;
}

function WorkspaceLoading() {
  const pathname = usePathname();
  const params = useSearchParams();

  if (pathname === '/workspace/staff') {
    const { section, chat } = staffWorkspaceLocation(params);
    return <DeskShell staff navigation={<StaffWorkspaceNavigation section={section} chat={chat} loading />}>
      <RouteLoading>Opening Staff View…</RouteLoading>
    </DeskShell>;
  }

  if (pathname === '/workspace') {
    return <StudentEntryShell profile={params.get('view') === 'profile'} student={params.get('student') ?? undefined} chat={params.get('chat')}>
      <RouteLoading>Opening Student View…</RouteLoading>
    </StudentEntryShell>;
  }

  return <RouteLoading fullPage>Loading workspace…</RouteLoading>;
}
