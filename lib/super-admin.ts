import { workspacePool } from '@/lib/workspace/db';

export type SuperAdmin = { id: string; username: string; sessionVersion: number };

export async function findSuperAdmin(identity?: { username: string } | { id: string }): Promise<SuperAdmin | null> {
  const lookup = identity && ('id' in identity ? { column: 'id', value: identity.id } : { column: 'username', value: identity.username });
  const { rows } = await workspacePool().query<SuperAdmin>(
    `SELECT id, username, session_version AS "sessionVersion" FROM super_admins WHERE enabled = true${lookup ? ` AND ${lookup.column} = $1` : ''}`,
    lookup ? [lookup.value] : [],
  );
  return rows[0] ?? null;
}
