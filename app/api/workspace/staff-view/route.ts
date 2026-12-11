import type { NextRequest } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { UUID_RE } from '@/lib/uuid';
import { listWorkspaceConversations } from '@/lib/workspace/data';
import { withWorkspace, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { searchWorkspaceMessages } from '@/lib/workspace/message-search';
import { isStaffSection } from '@/lib/workspace/staff-contracts';
import { getStaffWorkspaceHeader, staffPanelReaders } from '@/lib/workspace/staff-view';
import { recoverWorkspaceVectorJobs } from '@/lib/workspace/vector-jobs';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId, _email, _expiresAt, support) => {
    if (!support && request.headers.get('x-uni-desk-workspace') !== ownerId) {
      throw new WorkspaceError('Open the current workspace, then switch to Staff view.', 401);
    }
    const query = request.nextUrl.searchParams;
    const resource = query.get('resource');
    if (resource === 'header') return workspaceJson(await getStaffWorkspaceHeader(ownerId));
    if (resource === 'search') return workspaceJson(await searchWorkspaceMessages(ownerId, query.get('q'), { staff: true }));
    if (resource === 'row') {
      const id = query.get('chat') ?? '';
      if (!UUID_RE.test(id)) throw new WorkspaceError('Choose a chat.', 400);
      const [row] = await listWorkspaceConversations(ownerId, undefined, { staffOnly: true, id });
      return workspaceJson(row ?? null);
    }
    const section = query.get('view');
    if (!isStaffSection(section)) throw new WorkspaceError('Choose a staff section.', 400);
    if (section === 'sources' && (resource === 'initial' || resource === 'panel')) {
      waitUntil(recoverWorkspaceVectorJobs(ownerId).catch(() => console.warn('Could not recover queued workspace Vector jobs')));
    }
    if (resource === 'initial') {
      const [header, panel] = await Promise.all([getStaffWorkspaceHeader(ownerId), staffPanelReaders[section](ownerId)]);
      return workspaceJson({ header, panel });
    }
    if (resource === 'panel') return workspaceJson(await staffPanelReaders[section](ownerId));
    throw new WorkspaceError('Choose a staff resource.', 400);
  });
}
