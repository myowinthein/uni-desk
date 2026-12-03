import { handleCallback } from '@vercel/queue';
import { processWorkspaceTitle, workspaceTitleRetryDelay } from '@/lib/workspace/title-queue';

export const maxDuration = 30;

const handleQueue = handleCallback(processWorkspaceTitle, {
  retry: (_error, metadata) => ({ afterSeconds: workspaceTitleRetryDelay(metadata.deliveryCount) }),
});

export function POST(request: Request) {
  return handleQueue(request);
}
