import { UUID_RE } from '@/lib/uuid';
import { getWorkspaceThread } from './conversations';
import type { StudentWorkspaceSeed } from './contracts';
import { getWorkspaceRoster, listWorkspaceConversations } from './data';
import { workspacePool } from './db';
import { WorkspaceError } from './error';
import { studentWorkspaceLifetime, workspaceStarterQuestions } from './student-defaults';
import { conversationStudentId } from './students';
import type { temporarySession } from './temporary';

type Session = NonNullable<Awaited<ReturnType<typeof temporarySession>>>;
type PageParams = { view?: string | string[]; student?: string | string[]; chat?: string | string[] };

export async function studentWorkspacePrompts(ownerId: string) {
  const { rows } = await workspacePool().query<{ filename: string }>(
    `SELECT COALESCE(sheets #>> '{0,website,title}', filename) AS filename
     FROM workspace_source WHERE workspace_id = $1 AND enabled ORDER BY created_at, id`,
    [ownerId],
  );
  return workspaceStarterQuestions(rows.map(({ filename }) => filename));
}

async function linkedStudent(ownerId: string, conversationId: string) {
  const { rows: [conversation] } = await workspacePool().query<{ studentId: string }>(
    `SELECT ${conversationStudentId} AS "studentId" FROM workspace_conversation c WHERE workspace_id = $1 AND id = $2`,
    [ownerId, conversationId],
  );
  return conversation?.studentId;
}

async function readThread(ownerId: string, id: string) {
  try { return await getWorkspaceThread(ownerId, id); }
  catch (error) {
    if (error instanceof WorkspaceError && error.status === 404) return undefined;
    throw error;
  }
}

export async function readStudentChatList(ownerId: string, studentId: string, chat?: string, includePrompts = false) {
  const [conversations, prompts] = await Promise.all([
    listWorkspaceConversations(ownerId, studentId),
    includePrompts ? studentWorkspacePrompts(ownerId) : undefined,
  ]);
  const selected = conversations.find(item => item.id === chat) ?? conversations[0];
  const thread = selected ? await readThread(ownerId, selected.id) : undefined;
  return { conversations, prompts, thread };
}

export async function getStudentWorkspaceSeed(session: Session, params: PageParams): Promise<StudentWorkspaceSeed> {
  const profile = params.view === 'profile';
  const chatId = typeof params.chat === 'string' && UUID_RE.test(params.chat) ? params.chat.toLowerCase() : undefined;
  const [roster, requestedThread, prompts] = await Promise.all([
    getWorkspaceRoster(session.id),
    !profile && chatId ? readThread(session.id, chatId) : undefined,
    !profile ? studentWorkspacePrompts(session.id) : undefined,
  ]);
  const explicit = roster.students.find(student => student.id === params.student)?.id;
  const linkedId = profile && chatId && !explicit ? await linkedStudent(session.id, chatId) : undefined;
  const studentId = explicit
    ?? roster.students.find(student => student.id === (requestedThread?.conversation.studentId ?? linkedId))?.id
    ?? roster.student.id;
  const seed = { workspaceKey: session.id, roster, studentId, lifetime: studentWorkspaceLifetime(session) };
  if (profile) return seed;

  const conversations = await listWorkspaceConversations(session.id, studentId);
  const selected = conversations.find(({ id }) => id === chatId) ?? conversations[0];
  const seeded = requestedThread?.conversation;
  const current = seeded?.id === selected?.id && seeded?.revision === selected?.revision
    && seeded?.updatedAt === selected?.updatedAt && seeded?.messageCount === selected?.messageCount;
  const thread = selected && (current ? requestedThread : await readThread(session.id, selected.id));
  return { ...seed, chat: { conversations, thread, prompts: prompts ?? [] } };
}
