import type { PoolClient } from 'pg';
import { WORKSPACE_MAX_SOURCES, type WorkspaceSheet } from './contracts';
import { WorkspaceError } from './http';
import { storeWorkspaceSource } from './sources';

export async function checkWorkspaceSourceSlot(client: PoolClient, workspaceId: string, filename: string) {
  const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [workspaceId]);
  if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
  const existing = await client.query<{ filename: string }>('SELECT filename FROM workspace_source WHERE workspace_id = $1', [workspaceId]);
  if (existing.rows.some((item) => item.filename === filename)) throw new WorkspaceError('A source with this filename already exists.', 409);
  if (existing.rows.length >= WORKSPACE_MAX_SOURCES) throw new WorkspaceError(`This workspace can hold up to ${WORKSPACE_MAX_SOURCES} sources.`, 409);
}

export async function saveWorkspaceUpload(client: PoolClient, workspaceId: string, filename: string, sheets: WorkspaceSheet[]) {
  await checkWorkspaceSourceSlot(client, workspaceId, filename);
  const saved = await storeWorkspaceSource(client, workspaceId, filename, sheets);
  await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'upload')", [workspaceId]);
  return saved;
}
