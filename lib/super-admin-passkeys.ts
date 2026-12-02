import type { AuthenticatorTransportFuture } from '@simplewebauthn/server';
import { workspacePool, workspaceTransaction } from '@/lib/workspace/db';

export type AdminPasskey = {
  id: string; publicKey: string; counter: number; transports: AuthenticatorTransportFuture[];
  userHandle: string; createdAt: string;
};

const columns = `id, public_key AS "publicKey", counter::float8 AS counter, transports,
  user_handle AS "userHandle", created_at AS "createdAt"`;

export async function adminPasskeys(adminId: string, origin: string) {
  const { rows } = await workspacePool().query<AdminPasskey>(
    `SELECT ${columns} FROM super_admin_passkeys WHERE admin_id = $1 AND origin = $2 ORDER BY created_at`,
    [adminId, origin],
  );
  return rows;
}

export async function findAdminPasskey(adminId: string, origin: string, id: string) {
  const { rows } = await workspacePool().query<AdminPasskey>(
    `SELECT ${columns} FROM super_admin_passkeys WHERE admin_id = $1 AND origin = $2 AND id = $3`,
    [adminId, origin, id],
  );
  return rows[0] ?? null;
}

export async function advanceAdminPasskey(adminId: string, origin: string, id: string, previous: number, counter: number) {
  const result = await workspacePool().query(
    `UPDATE super_admin_passkeys SET counter = $1 WHERE id = $2 AND admin_id = $3 AND origin = $4 AND counter = $5
     AND EXISTS (SELECT 1 FROM super_admins WHERE id = $3 AND enabled = true)`,
    [counter, id, adminId, origin, previous],
  );
  return Boolean(result.rowCount);
}

export async function removeAdminPasskey(adminId: string, origin: string, id: string) {
  const result = await workspacePool().query(
    'DELETE FROM super_admin_passkeys WHERE admin_id = $1 AND origin = $2 AND id = $3', [adminId, origin, id],
  );
  return Boolean(result.rowCount);
}

export async function registerAdminPasskey(adminId: string, origin: string, key: AdminPasskey) {
  return workspaceTransaction(async client => {
    const admin = await client.query('SELECT id FROM super_admins WHERE id = $1 AND enabled = true FOR UPDATE', [adminId]);
    if (!admin.rowCount) return false;
    const { rows: [count] } = await client.query<{ count: number }>(
      'SELECT count(*)::integer AS count FROM super_admin_passkeys WHERE admin_id = $1 AND origin = $2', [adminId, origin],
    );
    if (count.count >= 8) return false;
    const result = await client.query(
      `INSERT INTO super_admin_passkeys (id, admin_id, origin, user_handle, public_key, counter, transports)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
      [key.id, adminId, origin, key.userHandle, key.publicKey, key.counter, JSON.stringify(key.transports)],
    );
    return Boolean(result.rowCount);
  });
}
