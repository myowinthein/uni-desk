import { redirect } from 'next/navigation';
import { getStudentWorkspaceSeed } from '@/lib/workspace/student-view';
import { requireWorkspaceSession } from '../request-session';
import { WorkspacePortal } from '../workspace-portal';

export default async function WorkspaceStudentPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const session = await requireWorkspaceSession();
  const seed = await getStudentWorkspaceSeed(session, searchParams).catch(() => undefined);
  if (session.expiresAt.getTime() <= Date.now()) redirect('/workspace/start?expired=1');
  if (!seed) return <WorkspacePortal key={session.id} />;
  return <WorkspacePortal key={seed.workspaceKey} studentSeed={seed} />;
}
