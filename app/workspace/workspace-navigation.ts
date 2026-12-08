import { PRIMARY_STUDENT_ID } from '@/lib/workspace/contracts';
import type { StaffSection } from '@/lib/workspace/staff-contracts';

export function studentWorkspaceHref(view: 'chats' | 'profile', { student, chat }: { student?: string; chat?: string | null } = {}) {
  const search = new URLSearchParams({ view });
  if (student && student !== PRIMARY_STUDENT_ID) search.set('student', student);
  if (view === 'chats' && chat) search.set('chat', chat);
  return `/workspace?${search}`;
}

export function staffWorkspaceHref(view: StaffSection, { workspace, chat }: { workspace?: string; chat?: string | null } = {}) {
  const search = new URLSearchParams({ view });
  if (workspace) search.set('workspace', workspace);
  if (view === 'chats' && chat) search.set('chat', chat);
  return `${workspace ? '/admin/workspaces' : '/workspace/staff'}?${search}`;
}
