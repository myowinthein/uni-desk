import { requireWorkspaceSession } from '../request-session';

export default async function AuthenticatedWorkspaceLayout({ children }: { children: React.ReactNode }) {
  await requireWorkspaceSession();
  return children;
}
