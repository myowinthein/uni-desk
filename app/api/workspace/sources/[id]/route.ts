import { waitUntil } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { UUID_RE } from '@/lib/uuid';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { workspacePool, workspaceTransaction } from '@/lib/workspace/db';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';
import { withWorkspace, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { removeWorkspaceVectors } from '@/lib/workspace/sources';
import { lockActiveWorkspace } from '@/lib/workspace/source-upload';
import { recordWorkspaceVectorJobs } from '@/lib/workspace/vector-job-store';
import { startWorkspaceVectorJobs } from '@/lib/workspace/vector-jobs';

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

export async function DELETE(request: NextRequest, params: Params) {
  return withWorkspace(request, async (ownerId) => {
    const id = sourceId(params);
    const vectorJobs = await workspaceTransaction(async client => {
      await lockActiveWorkspace(client, ownerId);
      const removed = await client.query(
        'DELETE FROM workspace_source WHERE workspace_id = $1 AND id = $2 AND NOT inherited', [ownerId, id],
      );
      if (!removed.rowCount) throw new WorkspaceError('Source not found.', 404);
      return recordWorkspaceVectorJobs(client, ownerId, [{ kind: 'remove', sourceId: id, rowIds: [] }]);
    });
    waitUntil(Promise.all([publishWorkspace(ownerId, { kind: 'sources', sourceId: id, removed: true, origin: workspaceEventOrigin(request) }),
      vectorJobs ? startWorkspaceVectorJobs(vectorJobs) : removeWorkspaceVectors(ownerId, id)]));
    return workspaceJson({ removed: true });
  });
}
