import type { NextRequest } from 'next/server';
import { UUID_RE } from '@/lib/uuid';
import { listWorkspaceConversations } from '@/lib/workspace/data';
import { withWorkspace, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { isStaffSection } from '@/lib/workspace/staff-contracts';
import { getStaffWorkspaceHeader, staffPanelReaders } from '@/lib/workspace/staff-view';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId, _email, _expiresAt, support) => {
    if (!support && request.headers.get('x-uni-desk-workspace') !== ownerId) {
      throw new WorkspaceError('Open the current workspace before loading Staff View.', 401);
    }
    const query = request.nextUrl.searchParams;
    const resource = query.get('resource');
    if (resource === 'header') return workspaceJson(await getStaffWorkspaceHeader(ownerId));
    if (resource === 'row') {
      const id = query.get('chat') ?? '';
      if (!UUID_RE.test(id)) throw new WorkspaceError('Choose a conversation.', 400);
      const [row] = await listWorkspaceConversations(ownerId, undefined, { staffOnly: true, id });
      return workspaceJson(row ?? null);
    }
    const section = query.get('view');
    if (!isStaffSection(section)) throw new WorkspaceError('Choose a staff section.', 400);
    if (resource === 'initial') {
      const [header, panel] = await Promise.all([getStaffWorkspaceHeader(ownerId), staffPanelReaders[section](ownerId)]);
      return workspaceJson({ header, panel });
    }
    if (resource === 'panel') return workspaceJson(await staffPanelReaders[section](ownerId));
    throw new WorkspaceError('Choose a staff resource.', 400);
  });
}
