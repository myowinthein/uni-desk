import type { NextRequest } from 'next/server';
import { getWorkspaceData } from '@/lib/workspace/data';
import { publishWorkspace } from '@/lib/workspace/events';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { readWorkspaceStudentDetails, readWorkspaceStudentId, removeWorkspaceStudent, saveWorkspaceStudent } from '@/lib/workspace/students';

async function save(request: NextRequest, create: boolean) {
  return withWorkspace(request, async (ownerId, email) => {
    const body = await workspaceBody(request);
    const details = readWorkspaceStudentDetails(body?.studentName, body?.program);
    if (!create && body?.studentId === undefined) throw new WorkspaceError('Choose a student to edit.', 400);
    await saveWorkspaceStudent(ownerId, details, create ? undefined : readWorkspaceStudentId(body?.studentId));
    await publishWorkspace(ownerId, { kind: 'roster' });
    return workspaceJson(await getWorkspaceData(ownerId, email), create ? 201 : 200);
  });
}

export async function POST(request: NextRequest) {
  return save(request, true);
}

export async function PUT(request: NextRequest) {
  return save(request, false);
}

export async function DELETE(request: NextRequest) {
  return withWorkspace(request, async (ownerId, email) => {
    const selection = request.nextUrl.searchParams.get('student');
    if (!selection) throw new WorkspaceError('Choose a student to remove.', 400);
    const id = readWorkspaceStudentId(selection);
    await removeWorkspaceStudent(ownerId, id);
    await publishWorkspace(ownerId, { kind: 'roster', removedStudentId: id });
    return workspaceJson(await getWorkspaceData(ownerId, email));
  });
}
