import type { NextRequest } from 'next/server';
import { profileNameError } from '@/lib/profile-fields';
import { getWorkspaceData, saveWorkspaceProfile } from '@/lib/workspace/data';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { readWorkspaceStudentDetails, readWorkspaceStudentId, saveWorkspaceStudent } from '@/lib/workspace/students';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';

export async function PUT(request: NextRequest) {
  return withWorkspace(request, async (ownerId, email, _expiresAt, support) => {
    const body = await workspaceBody(request);
    if (body && 'studentName' in body) {
      if (support) throw new WorkspaceError('Use Students to edit a student profile.', 403);
      const details = readWorkspaceStudentDetails(body.studentName, body.program);
      const student = await saveWorkspaceStudent(ownerId, details, body.studentId === undefined ? null : readWorkspaceStudentId(body.studentId));
      await publishWorkspace(ownerId, { kind: 'roster', student, origin: workspaceEventOrigin(request) });
      return workspaceJson(body.response === 'student' ? { student } : await getWorkspaceData(ownerId, email));
    }
    const name = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    if (profileNameError(name)) throw new WorkspaceError('Enter a display name up to 80 characters.', 400);
    await saveWorkspaceProfile(ownerId, name);
    await publishWorkspace(ownerId, { kind: 'organization', displayName: name, origin: workspaceEventOrigin(request) });
    return workspaceJson(support || body?.response === 'staff' ? { displayName: name } : await getWorkspaceData(ownerId, email));
  });
}
