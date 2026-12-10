import { studentWorkspaceLifetime } from '@/lib/workspace/student-defaults';
import { requireWorkspaceSession } from '../../request-session';
import { WorkspaceStaff } from '../../staff/workspace-staff';

export default async function WorkspaceStaffPage() {
  const session = await requireWorkspaceSession();
  if (!session) return null;
  return <WorkspaceStaff key={session.id} workspaceKey={session.id} verifiedLifetime={studentWorkspaceLifetime(session)} />;
}
