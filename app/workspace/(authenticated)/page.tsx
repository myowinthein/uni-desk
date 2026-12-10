import { studentWorkspaceLifetime } from '@/lib/workspace/student-defaults';
import { requireWorkspaceSession } from '../request-session';
import { StudentWorkspaceEntry } from '../student-entry';

export default async function WorkspaceStudentPage() {
  const session = await requireWorkspaceSession();
  if (!session) return null;
  return <StudentWorkspaceEntry key={session.id} workspaceKey={session.id} lifetime={studentWorkspaceLifetime(session)} />;
}
