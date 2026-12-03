import { UUID_RE } from '@/lib/uuid';
import { COLLEGE_SCORECARD_QUESTION, COLLEGE_SCORECARD_SAMPLE_NAME } from './college-scorecard';
import { getWorkspaceThread } from './conversations';
import type { StudentWorkspaceSeed } from './contracts';
import { getWorkspaceRoster, listWorkspaceConversations } from './data';
import { workspacePool } from './db';
import { DISCOVER_UNI_QUESTIONS, DISCOVER_UNI_SAMPLE_NAME } from './discover-uni';
import { WorkspaceError } from './error';
import { conversationStudentId } from './students';
import type { temporarySession } from './temporary';

type Session = NonNullable<Awaited<ReturnType<typeof temporarySession>>>;
type PageParams = { view?: string | string[]; student?: string | string[]; chat?: string | string[] };

export function studentWorkspaceLifetime(session: Session) {
  return { expiresAt: session.expiresAt.toISOString(), maxExpiresAt: session.maxExpiresAt.toISOString(), serverNow: new Date().toISOString() };
}

export async function studentWorkspacePrompts(ownerId: string) {
  const { rows } = await workspacePool().query<{ filename: string }>(
    'SELECT filename FROM workspace_source WHERE workspace_id = $1 AND enabled AND filename = ANY($2::text[])',
    [ownerId, [DISCOVER_UNI_SAMPLE_NAME, COLLEGE_SCORECARD_SAMPLE_NAME]],
  );
  const discover = rows.some(({ filename }) => filename === DISCOVER_UNI_SAMPLE_NAME);
  const scorecard = rows.some(({ filename }) => filename === COLLEGE_SCORECARD_SAMPLE_NAME);
  return [
    ...(discover ? DISCOVER_UNI_QUESTIONS.slice(0, scorecard ? 2 : 3) : []),
    ...(scorecard ? [COLLEGE_SCORECARD_QUESTION] : []),
  ];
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
