import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import type { NextRequest } from 'next/server';
import { isModel } from '@/app/chat/constants';
import { WORKSPACE_CHAT_TITLE_LIMIT } from '@/lib/chat-title';
import { refineChatTitle } from '@/lib/generate-chat-title';
import { UUID_RE } from '@/lib/guest-auth';
import { messageTooLong } from '@/lib/message-limits';
import { generateWorkspaceAnswer, summarizeWorkspace } from '@/lib/workspace/answer';
import { changeWorkspaceMode, getWorkspaceThread, saveWorkspaceAnswer, saveWorkspaceSummary, saveWorkspaceTurn, setWorkspaceConversationModel, setWorkspaceEnded, updateWorkspaceChatTitle } from '@/lib/workspace/conversations';
import { workspacePool } from '@/lib/workspace/db';
import { publishWorkspace } from '@/lib/workspace/events';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';

type Params = { params: { id: string } };

function conversationId({ params }: Params) {
  if (!UUID_RE.test(params.id)) throw new WorkspaceError('Conversation not found.', 404);
  return params.id;
}

export async function GET(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const thread = await getWorkspaceThread(ownerId, conversationId(params));
    if (!request.nextUrl.searchParams.has('summary')) return workspaceJson(thread);
    const limited = await checkGuestAiBudget(`workspace:${ownerId}`);
    if (limited) return limited;
    const model = request.nextUrl.searchParams.get('model');
    return workspaceJson({ summary: await summarizeWorkspace(ownerId, thread.messages, isModel(model) ? model : thread.conversation.geminiModel) });
  });
}

export async function POST(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId, _email, _expiry, support) => {
    const id = conversationId(params);
    const body = await workspaceBody(request);
    const action = body?.action;
    if (support && (action === 'request' || body?.role === 'guest')) {
      throw new WorkspaceError('Use staff actions while assisting a workspace.', 403);
    }

    if (action === 'model') {
      const model = body?.model;
      if (model !== null && !isModel(model)) throw new WorkspaceError('Choose an available model.', 400);
      await setWorkspaceConversationModel(ownerId, id, model);
      const [thread] = await Promise.all([getWorkspaceThread(ownerId, id), publishWorkspace(ownerId)]);
      return workspaceJson(thread);
    }

    if (action === 'end' || action === 'resume') {
      const conversation = await setWorkspaceEnded(ownerId, id, action === 'end');
      await publishWorkspace(ownerId);
      return workspaceJson({ conversation });
    }

    if (action === 'summarize') {
      const thread = await getWorkspaceThread(ownerId, id);
      const last = thread.messages.at(-1);
      if (!last) throw new WorkspaceError('There are no messages to summarize yet.', 409);
      if (last.kind === 'summary') return workspaceJson(thread);
      const limited = await checkGuestAiBudget(`workspace:${ownerId}`);
      if (limited) return limited;
      const model = isModel(body?.model) ? body.model : thread.conversation.geminiModel;
      const summary = await summarizeWorkspace(ownerId, thread.messages, model);
      await saveWorkspaceSummary(ownerId, id, last.id, summary);
      const [latest] = await Promise.all([getWorkspaceThread(ownerId, id), publishWorkspace(ownerId)]);
      return workspaceJson(latest);
    }

    if (action === 'request' || action === 'join' || action === 'leave') {
      await changeWorkspaceMode(ownerId, id, action);
      const [latest] = await Promise.all([getWorkspaceThread(ownerId, id), publishWorkspace(ownerId)]);
      return workspaceJson(latest);
    }

    const role = body?.role;
    const requestId = body?.requestId;
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (action !== 'message' || (role !== 'guest' && role !== 'admin')
      || typeof requestId !== 'string' || !UUID_RE.test(requestId) || !text || messageTooLong(text)) {
      throw new WorkspaceError('Enter a message within the character limit.', 400);
    }
    const turn = await saveWorkspaceTurn(ownerId, id, requestId, role, text);
    if (turn.type === 'limit') return turn.response;
    const notifySaved = publishWorkspace(ownerId);

    if (turn.type === 'generate') {
      try {
        const { conversation, messages } = await getWorkspaceThread(ownerId, id);
        const model = isModel(body?.model) ? body.model : conversation.geminiModel;
        const answer = await generateWorkspaceAnswer(ownerId, text, messages, model);
        if (await saveWorkspaceAnswer(ownerId, id, turn.revision, answer.text, answer.sources)) {
          await publishWorkspace(ownerId);
          const { titleSeed } = turn;
          if (titleSeed) {
            refineChatTitle(`workspace:${ownerId}`, text, WORKSPACE_CHAT_TITLE_LIMIT, async (title) => {
              if (title !== titleSeed && await updateWorkspaceChatTitle(ownerId, id, titleSeed, title)) {
                await publishWorkspace(ownerId);
              }
            });
          }
        }
      } catch {
        await notifySaved;
        await workspacePool().query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'ai_failure')", [ownerId]);
        return workspaceJson({
          ...await getWorkspaceThread(ownerId, id),
          messageSaved: true,
          error: 'Your question was saved. The AI couldn’t answer right now. Try another message or request staff.',
        }, 503);
      }
    }
    const [thread] = await Promise.all([getWorkspaceThread(ownerId, id), notifySaved]);
    return workspaceJson(thread);
  });
}
