import type { WorkspaceMessage } from '@/lib/workspace/contracts';

export type ChatAction = 'request' | 'join' | 'leave' | 'end' | 'resume';

export type ChatState = {
  draft: string;
  outgoing?: WorkspaceMessage;
  retry?: { requestId: string; text: string };
  busy?: 'message' | 'retry-reply' | 'summary' | 'model' | ChatAction;
  error: string;
};

export const emptyChatState: ChatState = { draft: '', error: '' };
