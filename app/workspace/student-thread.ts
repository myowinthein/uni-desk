import type { WorkspaceConversation, WorkspaceThread } from '@/lib/workspace/contracts';

export function isOlderSnapshot(incoming: WorkspaceConversation, current: WorkspaceConversation) {
  const revisionDelta = (incoming.revision ?? 0) - (current.revision ?? 0);
  return revisionDelta < 0 || (revisionDelta === 0 && (
    (incoming.messageCount ?? 0) < (current.messageCount ?? 0) ||
    Date.parse(incoming.updatedAt) < Date.parse(current.updatedAt)
  ));
}

export function mergeConversationSnapshot(incoming: WorkspaceConversation, current?: WorkspaceConversation) {
  if (!current || !isOlderSnapshot(incoming, current)) return incoming;
  if ((incoming.messageCount ?? 0) <= (current.messageCount ?? 0)) return current;
  return { ...current, messageCount: incoming.messageCount, preview: incoming.preview, hasStudentMessage: incoming.hasStudentMessage };
}

export function workspaceThreadCursor(thread?: WorkspaceThread) {
  return thread?.messages.findLast(message => message.kind !== 'summary')?.id;
}

export function mergeWorkspaceThreadChanges(incoming: WorkspaceThread, current?: WorkspaceThread): WorkspaceThread | undefined {
  if (!incoming.anchor) return incoming;
  const start = current?.messages.findIndex(message => message.id === incoming.anchor) ?? -1;
  if (!current || start < 0 || incoming.messages[0]?.id !== incoming.anchor) return;
  const messages = [...current.messages.slice(0, start), ...incoming.messages];
  if (messages.length !== incoming.conversation.messageCount) return;
  return { conversation: incoming.conversation, messages };
}
