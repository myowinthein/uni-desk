import { PRIMARY_STUDENT_ID } from '@/lib/workspace/contracts';
import { isStaffSection, type StaffSection } from '@/lib/workspace/staff-contracts';
import { UUID_RE } from '@/lib/uuid';

export type StudentViewReturn = { student: string; chat?: string | null };

export function studentWorkspaceHref(view: 'chats' | 'profile', { student, chat }: { student?: string; chat?: string | null } = {}) {
  const search = new URLSearchParams({ view });
  if (student && student !== PRIMARY_STUDENT_ID) search.set('student', student);
  if (view === 'chats' && chat) search.set('chat', chat);
  return `/workspace?${search}`;
}

export function staffWorkspaceHref(view: StaffSection, { workspace, chat, studentReturn }: {
  workspace?: string; chat?: string | null; studentReturn?: StudentViewReturn;
} = {}) {
  const search = new URLSearchParams({ view });
  if (workspace) search.set('workspace', workspace);
  if (view === 'chats' && chat) search.set('chat', chat);
  if (!workspace && studentReturn) {
    search.set('returnStudent', studentReturn.student);
    if (studentReturn.chat) search.set('returnChat', studentReturn.chat);
  }
  return `${workspace ? '/admin/workspaces' : '/workspace/staff'}?${search}`;
}

export function staffWorkspaceLocation(params: Pick<URLSearchParams, 'get'>) {
  const chatParam = params.get('chat');
  const chat = chatParam && UUID_RE.test(chatParam) ? chatParam.toLowerCase() : null;
  const view = params.get('view');
  const section: StaffSection = isStaffSection(view) ? view : chat ? 'chats' : 'dashboard';
  const returnStudent = params.get('returnStudent');
  const returnChat = params.get('returnChat');
  const studentReturn = returnStudent && (returnStudent === PRIMARY_STUDENT_ID || UUID_RE.test(returnStudent))
    ? { student: returnStudent.toLowerCase(), chat: returnChat && UUID_RE.test(returnChat) ? returnChat.toLowerCase() : null }
    : undefined;
  return { chat, chatParam, section, studentReturn };
}
