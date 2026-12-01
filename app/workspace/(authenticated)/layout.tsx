import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { workspaceUser } from '@/lib/workspace/auth';
import { temporaryToken } from '@/lib/workspace/temporary';

export default async function AuthenticatedWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const requestHeaders = headers();
  if (!await workspaceUser(requestHeaders)) {
    redirect(temporaryToken(requestHeaders) ? '/workspace/start?expired=1' : '/workspace/start');
  }

  return children;
}
