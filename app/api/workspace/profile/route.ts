import type { NextRequest } from 'next/server';
import { getWorkspaceData, saveWorkspaceProfile } from '@/lib/workspace/data';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { publishWorkspace } from '@/lib/workspace/events';

export async function PUT(request: NextRequest) {
  return withWorkspace(request, async (ownerId, email) => {
    const body = await workspaceBody(request);
    const name = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    if (!name || name.length > 80) throw new WorkspaceError('Enter a display name up to 80 characters.', 400);
    await saveWorkspaceProfile(ownerId, name);
    await publishWorkspace(ownerId);
    return workspaceJson(await getWorkspaceData(ownerId, email));
  });
}
