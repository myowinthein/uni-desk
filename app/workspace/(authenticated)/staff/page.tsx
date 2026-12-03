import { requireWorkspaceSession } from '../../request-session';
import { WorkspaceStaff } from '../../staff/workspace-staff';

export default async function WorkspaceStaffPage() {
  const session = await requireWorkspaceSession();
  return <WorkspaceStaff key={session.id} workspaceKey={session.id} />;
}
