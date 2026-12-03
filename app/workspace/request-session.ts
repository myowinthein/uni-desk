import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { workspaceUser } from '@/lib/workspace/auth';
import { temporaryToken } from '@/lib/workspace/temporary';

export const requireWorkspaceSession = cache(async () => {
  const requestHeaders = headers();
  const session = await workspaceUser(requestHeaders);
  if (!session) redirect(temporaryToken(requestHeaders) ? '/workspace/start?expired=1' : '/workspace/start');
  return session;
});
