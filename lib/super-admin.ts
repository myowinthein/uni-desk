import { workspacePool } from '@/lib/workspace/db';

export type SuperAdmin = { id: string; username: string; sessionVersion: number };

export async function findSuperAdmin(username?: string): Promise<SuperAdmin | null> {
  const { rows } = await workspacePool().query<SuperAdmin>(
    `SELECT id, username, session_version AS "sessionVersion" FROM super_admins WHERE enabled = true${username === undefined ? '' : ' AND username = $1'}`,
    username === undefined ? [] : [username],
  );
  return rows[0] ?? null;
}
