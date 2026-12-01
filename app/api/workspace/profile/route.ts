import type { NextRequest } from 'next/server';
import { getWorkspaceData, saveWorkspaceProfile } from '@/lib/workspace/data';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { workspacePool } from '@/lib/workspace/db';
import { publishWorkspace } from '@/lib/workspace/events';

export async function PUT(request: NextRequest) {
  return withWorkspace(request, async (ownerId, email) => {
    const body = await workspaceBody(request);
    if (body && 'studentName' in body) {
      const name = typeof body.studentName === 'string' ? body.studentName.trim() : '';
      const program = typeof body.program === 'string' ? body.program.trim() : '';
      if (!name || name.length > 80 || program.length > 120) {
        throw new WorkspaceError('Enter a name up to 80 characters and a program up to 120 characters.', 400);
      }
      await workspacePool().query(
        'UPDATE workspace_profile SET student_name = $2, student_program = $3 WHERE owner_id = $1',
        [ownerId, name, program],
      );
      await publishWorkspace(ownerId);
      return workspaceJson(await getWorkspaceData(ownerId, email));
    }
    const name = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    if (!name || name.length > 80) throw new WorkspaceError('Enter a display name up to 80 characters.', 400);
    await saveWorkspaceProfile(ownerId, name);
    await publishWorkspace(ownerId);
    return workspaceJson(await getWorkspaceData(ownerId, email));
  });
}
