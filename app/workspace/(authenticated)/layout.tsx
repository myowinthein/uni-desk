import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { workspaceUser } from '@/lib/workspace/auth';
import { WorkspacePortal } from '../workspace-portal';

export default async function AuthenticatedWorkspaceLayout({ children }: { children: React.ReactNode }) {
  if (!await workspaceUser(headers())) redirect('/workspace/sign-in');

  return <><WorkspacePortal />{children}</>;
}
