import type { ReactNode } from 'react';
import { DeskNavigation, type DeskLink } from '@/app/components/DeskNavigation';
import { staffSections, type StaffSection } from '@/lib/workspace/staff-contracts';
import { staffWorkspaceHref, studentWorkspaceHref } from '../workspace-navigation';

export function StaffWorkspaceNavigation({ section, chat, workspaceId, studentHref = studentWorkspaceHref('chats'), waiting, loading = false, onNavigate, onHomeClick,
  sessionControl }: {
  section: StaffSection;
  chat?: string | null;
  workspaceId?: string;
  studentHref?: string;
  waiting?: number;
  loading?: boolean;
  onNavigate?: DeskLink['onClick'];
  onHomeClick?: DeskLink['onClick'];
  sessionControl?: ReactNode;
}) {
  return <DeskNavigation home={workspaceId ? '/admin' : '/'} onHomeClick={onHomeClick} label="Staff workspace navigation"
    workspaceSections={{ collapseOnMobile: true, waiting }}
    links={staffSections.map(([id, label]) => ({
      href: staffWorkspaceHref(id, { workspace: workspaceId, chat }), label, current: section === id, onClick: onNavigate,
    }))}
    viewSwitch={workspaceId || loading ? undefined : { href: studentHref, label: 'Student view', accessibleLabel: 'Switch to student view' }}
    sessionControl={sessionControl} />;
}
