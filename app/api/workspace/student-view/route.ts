import type { NextRequest } from 'next/server';
import { getWorkspaceRoster, listWorkspaceConversations } from '@/lib/workspace/data';
import { workspaceFailure, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { searchWorkspaceMessages } from '@/lib/workspace/message-search';
import { studentWorkspaceLifetime } from '@/lib/workspace/student-defaults';
import { getStudentWorkspaceSeed, readStudentChatList, studentWorkspacePrompts } from '@/lib/workspace/student-view';
import { studentResourceVersion } from '@/lib/workspace/student-sync';
import { getPrimaryWorkspaceStudentId, readWorkspaceStudentId } from '@/lib/workspace/students';
import { temporarySession } from '@/lib/workspace/temporary';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await temporarySession(request.headers);
    if (!session) throw new WorkspaceError('Your temporary workspace has expired. Open a new workspace to continue.', 401);
    const query = request.nextUrl.searchParams;
    if (query.get('workspaceKey') !== session.id) throw new WorkspaceError('Your workspace changed. Open it again to continue.', 401);
    const requestedStudent = query.get('student');
    const selectedStudent = async () => requestedStudent === null
      ? getPrimaryWorkspaceStudentId(session.id) : readWorkspaceStudentId(requestedStudent);
    switch (query.get('resource')) {
      case 'initial': return workspaceJson(await getStudentWorkspaceSeed(session, {
        view: query.get('view') ?? undefined, student: query.get('student') ?? undefined, chat: query.get('chat') ?? undefined,
      }));
      case 'chat': return workspaceJson(await readStudentChatList(session.id, await selectedStudent(),
        query.get('chat') ?? undefined, query.get('prompts') === '1'));
      case 'sync': {
        const student = query.get('student');
        const [roster, conversations, prompts] = await Promise.all([
          getWorkspaceRoster(session.id),
          student ? listWorkspaceConversations(session.id, readWorkspaceStudentId(student)) : undefined,
          student ? studentWorkspacePrompts(session.id) : undefined,
        ]);
        const [rosterVersion, conversationVersion, promptVersion] = await Promise.all([
          studentResourceVersion('roster', roster),
          conversations && studentResourceVersion('conversations', conversations),
          prompts && studentResourceVersion('prompts', prompts),
        ]);
        return workspaceJson({
          lifetime: studentWorkspaceLifetime(session),
          ...(rosterVersion !== query.get('rosterVersion') && { roster }),
          ...(conversationVersion !== query.get('conversationVersion') && { conversations }),
          ...(promptVersion !== query.get('promptVersion') && { prompts }),
          selected: conversations?.find(item => item.id === query.get('chat')),
        });
      }
      case 'lifetime': return workspaceJson(studentWorkspaceLifetime(session));
      case 'roster': return workspaceJson(await getWorkspaceRoster(session.id));
      case 'conversations': return workspaceJson(await listWorkspaceConversations(session.id, await selectedStudent()));
      case 'search': return workspaceJson(await searchWorkspaceMessages(session.id, query.get('q'), {
        studentId: await selectedStudent(),
      }));
      case 'prompts': return workspaceJson(await studentWorkspacePrompts(session.id));
      default: throw new WorkspaceError('Choose a workspace resource.', 400);
    }
  } catch (error) {
    return workspaceFailure(error);
  }
}
