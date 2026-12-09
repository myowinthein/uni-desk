import { PRIMARY_STUDENT_ID } from '@/lib/workspace/contracts';
import { isStaffSection, type StaffSection } from '@/lib/workspace/staff-contracts';
import { UUID_RE } from '@/lib/uuid';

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

export function staffWorkspaceLocation(params: Pick<URLSearchParams, 'get'>) {
  const chatParam = params.get('chat');
  const chat = chatParam && UUID_RE.test(chatParam) ? chatParam.toLowerCase() : null;
  const view = params.get('view');
  const section: StaffSection = isStaffSection(view) ? view : chat ? 'chats' : 'dashboard';
  return { chat, chatParam, section };
}
