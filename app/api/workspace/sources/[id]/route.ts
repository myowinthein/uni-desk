import { waitUntil } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { UUID_RE } from '@/lib/guest-auth';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { workspacePool } from '@/lib/workspace/db';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';
import { withWorkspace, workspaceBody, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { removeWorkspaceVectors } from '@/lib/workspace/sources';

export const dynamic = 'force-dynamic';

type Params = { params: { id: string } };

function sourceId({ params }: Params) {
  if (!UUID_RE.test(params.id)) throw new WorkspaceError('Source not found.', 404);
  return params.id;
}

export async function GET(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const data = await workspacePool().query<{ sheets: WorkspaceSheet[] }>(
      'SELECT sheets FROM workspace_source WHERE workspace_id = $1 AND id = $2', [ownerId, sourceId(params)],
    );
    if (!data.rowCount) throw new WorkspaceError('Source not found.', 404);
    return workspaceJson(data.rows[0]);
  });
}

export async function PATCH(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request, 1024);
    if (typeof body?.enabled !== 'boolean') throw new WorkspaceError('Choose whether to use this source in AI answers.', 400);
    const changed = await workspacePool().query(
      'UPDATE workspace_source SET enabled = $3 WHERE workspace_id = $1 AND id = $2',
      [ownerId, sourceId(params), body.enabled],
    );
    if (!changed.rowCount) throw new WorkspaceError('Source not found.', 404);
    waitUntil(publishWorkspace(ownerId, { kind: 'sources', sourceId: sourceId(params), enabled: body.enabled, origin: workspaceEventOrigin(request) }));
    return workspaceJson({ enabled: body.enabled });
  });
}

export async function DELETE(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const id = sourceId(params);
    const removed = await workspacePool().query(
      'DELETE FROM workspace_source WHERE workspace_id = $1 AND id = $2 AND NOT inherited', [ownerId, id],
    );
    if (!removed.rowCount) throw new WorkspaceError('Source not found.', 404);
    waitUntil(Promise.all([publishWorkspace(ownerId, { kind: 'sources', sourceId: id, removed: true, origin: workspaceEventOrigin(request) }),
      removeWorkspaceVectors(ownerId, id)]));
    return workspaceJson({ removed: true });
  });
}
