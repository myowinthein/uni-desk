import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { workspaceUser } from '@/lib/workspace/auth';
import { temporaryToken } from '@/lib/workspace/temporary';
import { readVerifiedSession } from '@/lib/workspace/database-error.mjs';

export const requireWorkspaceSession = cache(async () => {
  const requestHeaders = headers();
  const session = await readVerifiedSession(() => workspaceUser(requestHeaders));
  if (session === null) redirect(temporaryToken(requestHeaders) ? '/workspace/start?expired=1' : '/workspace/start');
  return session;
});
