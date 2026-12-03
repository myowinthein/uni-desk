import { send } from '@vercel/queue';
import { educationChatTitle, WORKSPACE_CHAT_TITLE_LIMIT, WORKSPACE_PENDING_CHAT_TITLE } from '@/lib/chat-title';
import { generateWorkspaceChatTitle } from './answer';
import { getWorkspaceThread, updateWorkspaceConversationTitle } from './conversations';
import type { WorkspaceThread } from './contracts';
import { WorkspaceError } from './error';
import { publishWorkspace } from './events';
import { TEMPORARY_MAX_SECONDS } from './temporary';

const topic = 'workspace-conversation-title';
const retryDelays = [30, 120, 600, 900];

type TitleJob = { ownerId: string; conversationId: string };

function pendingQuestion({ conversation, messages }: WorkspaceThread) {
  for (const message of messages) {
    if (message.role !== 'guest') continue;
    const previousFallback = educationChatTitle(message.text, WORKSPACE_CHAT_TITLE_LIMIT);
    if (!previousFallback) continue;
    if (conversation.title === WORKSPACE_PENDING_CHAT_TITLE || conversation.title === previousFallback) return message.text;
    return;
  }
}

export async function enqueueWorkspaceTitle(ownerId: string, thread: WorkspaceThread) {
  if (!pendingQuestion(thread)) return;
  const conversationId = thread.conversation.id;
  await send(topic, { ownerId, conversationId } satisfies TitleJob, {
    idempotencyKey: conversationId,
    retentionSeconds: TEMPORARY_MAX_SECONDS,
  });
}

export async function processWorkspaceTitle({ ownerId, conversationId }: TitleJob) {
  let thread: WorkspaceThread;
  try {
    thread = await getWorkspaceThread(ownerId, conversationId, true);
  } catch (error) {
    if (error instanceof WorkspaceError && error.status === 404) return;
    throw error;
  }
  const question = pendingQuestion(thread);
  if (!question) return;

  const { title: expectedTitle, geminiModel } = thread.conversation;
  const title = await generateWorkspaceChatTitle(ownerId, question, expectedTitle, geminiModel);
  if (!title) throw new Error('Gemini did not return a usable workspace title.');
  const conversationUpdate = await updateWorkspaceConversationTitle(ownerId, conversationId, expectedTitle, title);
  if (conversationUpdate) await publishWorkspace(ownerId, { kind: 'metadata', conversation: conversationUpdate });
}

export function workspaceTitleRetryDelay(deliveryCount: number) {
  return retryDelays[Math.min(deliveryCount, retryDelays.length) - 1];
}
