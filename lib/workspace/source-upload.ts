import type { WorkspaceQuery } from './db';
import { workspaceAnalyticsSchema } from './analytics-schema';
import { WORKSPACE_MAX_SOURCES, type WorkspaceSheet } from './contracts';
import { WorkspaceError } from './error';
import { storeWorkspaceSource } from './sources';
import { recordWorkspaceVectorJobs } from './vector-job-store';

export async function lockActiveWorkspace(client: WorkspaceQuery, ownerId: string) {
  const { rows: [session] } = await client.query<{ maxExpiresAt: Date }>(
    `SELECT s.max_expires_at AS "maxExpiresAt"
     FROM workspace_temporary_session s JOIN workspace_auth_user u ON s.owner_id = u.id
     WHERE u.id = $1 AND s.expires_at > now() FOR KEY SHARE OF u`, [ownerId],
  );
  if (!session) throw new WorkspaceError('This workspace has expired. Open a new workspace to upload a source.', 401);
  return session;
}

export async function checkWorkspaceSourceSlot(client: WorkspaceQuery, workspaceId: string, filename: string) {
  const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [workspaceId]);
  if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
  const existing = await client.query<{ filename: string; inherited: boolean }>('SELECT filename, inherited FROM workspace_source WHERE workspace_id = $1', [workspaceId]);
  if (existing.rows.some((item) => item.filename === filename)) throw new WorkspaceError('A source with this filename already exists.', 409);
  if (existing.rows.filter(source => !source.inherited).length >= WORKSPACE_MAX_SOURCES) throw new WorkspaceError(`You can upload up to ${WORKSPACE_MAX_SOURCES} sources in this workspace.`, 409);
}

export async function saveWorkspaceUpload(client: WorkspaceQuery, workspaceId: string, filename: string, sheets: WorkspaceSheet[], originalBytes?: number) {
  await checkWorkspaceSourceSlot(client, workspaceId, filename);
  const saved = await storeWorkspaceSource(client, workspaceId, filename, sheets);
  if (originalBytes !== undefined && (await workspaceAnalyticsSchema(client)).available) {
    await client.query('UPDATE workspace_source SET original_size_bytes = $3 WHERE workspace_id = $1 AND id = $2',
      [workspaceId, saved.source.id, originalBytes]);
  }
  await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'upload')", [workspaceId]);
  const vectorJobs = await recordWorkspaceVectorJobs(client, workspaceId, [
    { kind: 'index', sourceId: saved.source.id, rowIds: saved.rows.map(row => row.id) },
  ]);
  return { ...saved, vectorJobs };
}
