import { checkWorkspaceAiBudget } from '@/lib/workspace/ai-budget';
import { waitUntil } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { isAvailableGeminiModel, isModelId } from '@/lib/gemini-models';
import { readGeminiSettings } from '@/lib/gemini-settings';
import { UUID_RE } from '@/lib/uuid';
import { isGeminiRateLimit } from '@/lib/gemini-errors';
import { messageTooLong } from '@/lib/message-limits';
import { generateWorkspaceAnswer, summarizeWorkspace } from '@/lib/workspace/answer';
import type { WorkspaceThread } from '@/lib/workspace/contracts';
import { changeWorkspaceMode, failWorkspaceReply, getWorkspaceThread, reserveWorkspaceReplyRetry, saveWorkspaceAnswer, saveWorkspaceSummary, saveWorkspaceTurn, setWorkspaceConversationModel, setWorkspaceEnded } from '@/lib/workspace/conversations';
import { workspacePool } from '@/lib/workspace/db';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { enqueueWorkspaceTitle } from '@/lib/workspace/title-queue';
import { WorkspaceSourceSearchError } from '@/lib/workspace/error';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Params = { params: { id: string } };

function conversationId({ params }: Params) {
  if (!UUID_RE.test(params.id)) throw new WorkspaceError('Chat not found.', 404);
  return params.id;
}

async function summarizeConversation(...parameters: Parameters<typeof summarizeWorkspace>) {
  try {
    return await summarizeWorkspace(...parameters);
  } catch (error) {
    if (isGeminiRateLimit(error)) throw new WorkspaceError('The AI has reached its request limit. Wait a moment and try again.', 429);
    throw new WorkspaceError('The summary is temporarily unavailable. Try again.', 503);
  }
}

function queueSavedQuestionTitle(ownerId: string, thread: Promise<WorkspaceThread>) {
  waitUntil(thread.then(snapshot => enqueueWorkspaceTitle(ownerId, snapshot))
    .catch(() => console.warn('Could not queue the workspace chat title.')));
}

function answerFailureText(error: unknown) {
  if (error instanceof WorkspaceSourceSearchError) return `Your question was saved. ${error.message}`;
  return isGeminiRateLimit(error)
    ? 'Your question was saved. The AI reached its request limit. Wait a moment or request staff.'
    : 'Your question was saved. The AI couldn’t answer right now. Retry the answer or request staff.';
}

async function generateAndSaveWorkspaceReply(
  ownerId: string,
  id: string,
  text: string,
  revision: number,
  messages: WorkspaceThread['messages'],
  ...preferences: unknown[]
) {
  const answer = await generateWorkspaceAnswer(ownerId, text, messages, ...preferences);
  const saved = await saveWorkspaceAnswer(ownerId, id, revision, answer.text, answer.sources, answer.replyModel);
  if (saved && answer.populateCache) waitUntil(answer.populateCache());
  return saved;
}

function recordWorkspaceReplyFailure(ownerId: string) {
  return workspacePool().query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'ai_failure')", [ownerId])
    .catch(() => console.warn('Could not record workspace AI failure.'));
}

function continueWorkspaceReply(ownerId: string, id: string, text: string, revision: number) {
  const thread = getWorkspaceThread(ownerId, id, true);
  queueSavedQuestionTitle(ownerId, thread);
  waitUntil((async () => {
    try {
      const { conversation, messages } = await thread;
      if (conversation.mode !== 'ai' || conversation.revision !== revision) return;
      if (!await generateAndSaveWorkspaceReply(ownerId, id, text, revision, messages, conversation.geminiModel)) return;
    } catch (error) {
      if (error instanceof WorkspaceError && error.status === 404) return;
      if (!await failWorkspaceReply(ownerId, id, revision, answerFailureText(error))) return;
      await recordWorkspaceReplyFailure(ownerId);
    }
    await publishWorkspace(ownerId, { kind: 'thread', id });
  })().catch(() => console.warn('Could not finish the saved workspace reply.')));
}

async function replyToSavedQuestion(ownerId: string, id: string, text: string, revision: number, preferred: unknown, thread: Promise<WorkspaceThread>, origin?: string) {
  try {
    const { conversation, messages } = await thread;
    if (conversation.mode !== 'ai' || conversation.revision !== revision) return workspaceJson({ conversation, messages });
    const preferences = isModelId(preferred) ? [preferred, conversation.geminiModel] : [conversation.geminiModel];
    if (await generateAndSaveWorkspaceReply(ownerId, id, text, revision, messages, ...preferences)) {
      await publishWorkspace(ownerId, { kind: 'thread', id, origin });
    }
  } catch (error) {
    const latest = await getWorkspaceThread(ownerId, id);
    if (latest.conversation.revision !== revision || latest.messages.findLast(message => message.kind !== 'summary')?.role === 'ai') {
      return workspaceJson(latest);
    }
    const failureText = answerFailureText(error);
    await failWorkspaceReply(ownerId, id, revision, failureText).catch(() => {});
    await publishWorkspace(ownerId, { kind: 'thread', id, origin });
    await recordWorkspaceReplyFailure(ownerId);
    return workspaceJson({
      ...latest, messageSaved: true,
      error: failureText,
    }, 503);
  }
  return workspaceJson(await getWorkspaceThread(ownerId, id));
}

export async function GET(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const id = conversationId(params);
    const after = request.nextUrl.searchParams.get('after');
    const thread = after && UUID_RE.test(after) && !request.nextUrl.searchParams.has('summary')
      ? await getWorkspaceThread(ownerId, id, false, after) : await getWorkspaceThread(ownerId, id);
    if (!request.nextUrl.searchParams.has('summary')) return workspaceJson(thread);
    const limited = await checkWorkspaceAiBudget(ownerId);
    if (limited) return limited;
    const model = request.nextUrl.searchParams.get('model');
    const preferences = isModelId(model) ? [model, thread.conversation.geminiModel] : [thread.conversation.geminiModel];
    return workspaceJson({ summary: await summarizeConversation(ownerId, thread.messages, ...preferences) });
  });
}

export async function POST(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId, _email, _expiry, support) => {
    const id = conversationId(params);
    const body = await workspaceBody(request);
    const action = body?.action;
    const origin = workspaceEventOrigin(request);
    const metadataOnly = body?.response === 'metadata';
    const changesOnly = body?.response === 'changes';
    const after = typeof body?.after === 'string' && UUID_RE.test(body.after) ? body.after : undefined;
    const readChanges = () => after ? getWorkspaceThread(ownerId, id, false, after) : getWorkspaceThread(ownerId, id);
    if (support && (action === 'request' || action === 'retry-reply' || body?.role === 'guest')) {
      throw new WorkspaceError('Use staff actions while assisting a workspace.', 403);
    }

    if (action === 'retry-reply') {
      const messageId = body?.messageId;
      const revision = body?.revision;
      if (typeof messageId !== 'string' || !UUID_RE.test(messageId) || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) {
        throw new WorkspaceError('Choose a saved question to retry.', 400);
      }
      const turn = await reserveWorkspaceReplyRetry(ownerId, id, messageId, revision);
      if (turn.type === 'limit') return turn.response;
      if (changesOnly) {
        if (turn.type === 'generate') {
          continueWorkspaceReply(ownerId, id, turn.text, turn.revision);
          waitUntil(publishWorkspace(ownerId, { kind: 'thread', id, origin }));
        }
        return workspaceJson(await readChanges());
      }
      if (turn.type === 'changed') return workspaceJson(await getWorkspaceThread(ownerId, id));
      const thread = getWorkspaceThread(ownerId, id);
      queueSavedQuestionTitle(ownerId, thread);
      return replyToSavedQuestion(ownerId, id, turn.text, turn.revision, undefined, thread, origin);
    }

    if (action === 'model') {
      const model = body?.model;
      if (model !== null && (!isModelId(model) || !isAvailableGeminiModel(model, (await readGeminiSettings()).models))) {
        throw new WorkspaceError('Choose an available model.', 400);
      }
      const conversation = await setWorkspaceConversationModel(ownerId, id, model);
      await publishWorkspace(ownerId, { kind: 'metadata', conversation, origin });
      return workspaceJson(metadataOnly ? { conversation } : await getWorkspaceThread(ownerId, id));
    }

    if (action === 'end' || action === 'resume') {
      const conversation = await setWorkspaceEnded(ownerId, id, action === 'end');
      await publishWorkspace(ownerId, { kind: 'metadata', conversation, modeChanged: true, origin });
      return workspaceJson({ conversation });
    }

    if (action === 'summarize') {
      const thread = await getWorkspaceThread(ownerId, id);
      const last = thread.messages.at(-1);
      if (!last) throw new WorkspaceError('There are no messages to summarize yet.', 409);
      if (last.kind === 'summary') return workspaceJson(changesOnly ? await readChanges() : thread);
      const limited = await checkWorkspaceAiBudget(ownerId);
      if (limited) return limited;
      const preferences = isModelId(body?.model) ? [body.model, thread.conversation.geminiModel] : [thread.conversation.geminiModel];
      const summary = await summarizeConversation(ownerId, thread.messages, ...preferences);
      await saveWorkspaceSummary(ownerId, id, last.id, summary);
      const [latest] = await Promise.all([readChanges(), publishWorkspace(ownerId, { kind: 'thread', id, origin })]);
      return workspaceJson(latest);
    }

    if (action === 'request' || action === 'join' || action === 'leave') {
      const conversation = await changeWorkspaceMode(ownerId, id, action);
      await publishWorkspace(ownerId, { kind: 'metadata', conversation, modeChanged: true, origin });
      return workspaceJson(metadataOnly ? { conversation } : await getWorkspaceThread(ownerId, id));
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
    if (changesOnly) {
      if (turn.type === 'generate') continueWorkspaceReply(ownerId, id, text, turn.revision);
      else if (role === 'guest') queueSavedQuestionTitle(ownerId, getWorkspaceThread(ownerId, id, true));
      waitUntil(publishWorkspace(ownerId, { kind: 'thread', id, origin }));
      return workspaceJson(await readChanges());
    }
    const notifySaved = publishWorkspace(ownerId, { kind: 'thread', id, origin });
    const thread = getWorkspaceThread(ownerId, id);
    if (role === 'guest') queueSavedQuestionTitle(ownerId, thread);

    if (turn.type === 'generate') {
      const [response] = await Promise.all([replyToSavedQuestion(ownerId, id, text, turn.revision, body?.model, thread, origin), notifySaved]);
      return response;
    }
    const [latest] = await Promise.all([thread, notifySaved]);
    return workspaceJson(latest);
  });
}
