import type { WorkspaceThread } from '@/lib/workspace/contracts';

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
