import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { UUID_RE } from '@/lib/guest-auth';
import { workspaceUser } from '@/lib/workspace/auth';
import { WorkspacePortal } from './workspace-portal';

export async function WorkspaceEntry({ view, chat }: { view: 'student' | 'staff'; chat?: string }) {
  const user = await workspaceUser(headers());
  if (!user) redirect('/workspace/sign-in');
  return <WorkspacePortal view={view} initialChat={chat && UUID_RE.test(chat) ? chat : null} />;
}
