import { randomUUID } from 'node:crypto';
import type { WorkspaceQuery } from './db';

export type WorkspaceVectorJob = {
  kind: 'index' | 'retire' | 'remove';
  sourceId: string;
  rowIds: string[];
};

export async function vectorJobStorage(client: WorkspaceQuery) {
  const result = await client.query<{ available: boolean }>(
    `SELECT COALESCE(has_table_privilege(job.table_name, 'SELECT') AND has_table_privilege(job.table_name, 'INSERT')
       AND has_table_privilege(job.table_name, 'UPDATE') AND has_table_privilege(job.table_name, 'DELETE'), false) AS available
     FROM (SELECT to_regclass('workspace_vector_job') AS table_name) job`,
  );
  return result.rows[0]?.available === true;
}

export async function recordWorkspaceVectorJobs(client: WorkspaceQuery, workspaceId: string, work: WorkspaceVectorJob[]) {
  if (!await vectorJobStorage(client)) return null;
  const jobs = work.flatMap<WorkspaceVectorJob & { id: string }>(({ kind, sourceId, rowIds }) => {
    if (kind === 'remove') return [{ id: randomUUID(), kind, sourceId, rowIds: [] }];
    const batches = [];
    for (let offset = 0; offset < rowIds.length; offset += 100) {
      batches.push({ id: randomUUID(), kind, sourceId, rowIds: rowIds.slice(offset, offset + 100) });
    }
    return batches;
  });
  if (jobs.length) await client.query(
    `INSERT INTO workspace_vector_job (id, workspace_id, source_id, kind, row_ids)
     SELECT job.id, $1, job."sourceId", job.kind, job."rowIds"
       FROM jsonb_to_recordset($2::jsonb) AS job(id uuid, "sourceId" uuid, kind text, "rowIds" uuid[])`,
    [workspaceId, JSON.stringify(jobs)],
  );
  return jobs.map(job => job.id);
}
