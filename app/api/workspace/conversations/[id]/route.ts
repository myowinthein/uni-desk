import type { NextRequest } from 'next/server';
import { UUID_RE } from '@/lib/guest-auth';
import { messageTooLong } from '@/lib/message-limits';
import { generateWorkspaceAnswer } from '@/lib/workspace/answer';
import { changeWorkspaceMode, getWorkspaceThread, saveWorkspaceAnswer, saveWorkspaceTurn } from '@/lib/workspace/conversations';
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
  return withWorkspace(request, async (ownerId) => workspaceJson(await getWorkspaceThread(ownerId, conversationId(params))));
}

export async function POST(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const id = conversationId(params);
    const body = await workspaceBody(request);
    const action = body?.action;

    if (action === 'request' || action === 'join' || action === 'leave' || action === 'end') {
      await changeWorkspaceMode(ownerId, id, action);
      await publishWorkspace(ownerId);
      return workspaceJson(await getWorkspaceThread(ownerId, id));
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
    await publishWorkspace(ownerId);

    if (turn.type === 'generate') {
      try {
        const { messages } = await getWorkspaceThread(ownerId, id);
        const answer = await generateWorkspaceAnswer(ownerId, text, messages);
        if (await saveWorkspaceAnswer(ownerId, id, turn.revision, answer.text, answer.sources)) await publishWorkspace(ownerId);
      } catch {
        await workspacePool().query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'ai_failure')", [ownerId]);
        return workspaceJson({
          ...await getWorkspaceThread(ownerId, id),
          messageSaved: true,
          error: 'Your question was saved. The AI couldn’t answer right now. Try another message or request staff.',
        }, 503);
      }
    }
    return workspaceJson(await getWorkspaceThread(ownerId, id));
  });
}
