import { handleCallback } from '@vercel/queue';
import { processWorkspaceVectorJob, vectorJobRetrySeconds } from '@/lib/workspace/vector-jobs';

export const maxDuration = 30;

const handleQueue = handleCallback(processWorkspaceVectorJob, {
  retry: error => ({ afterSeconds: vectorJobRetrySeconds(error) }),
});

export function POST(request: Request) {
  return handleQueue(request);
}
