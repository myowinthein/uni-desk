import { createHash, timingSafeEqual } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import { commonAdminPasswordHashes } from '@/lib/admin-common-password-hashes';
import { workspacePool } from '@/lib/workspace/db';
import type { SuperAdmin } from '@/lib/super-admin';

type AdminPassword = SuperAdmin & { password_hash: string };

export function hashAdminPassword(password: string) {
  return hash(password, { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export function isCommonAdminPassword(password: string, username: string) {
  const candidate = password.trim().toLowerCase();
  return !candidate || candidate === username.toLowerCase()
    || commonAdminPasswordHashes.has(createHash('sha256').update(candidate).digest('hex'));
}

export async function verifyAdminPasswordHash(stored: string, password: string) {
  if (/^[a-f0-9]{64}$/.test(stored)) {
    return timingSafeEqual(createHash('sha256').update(password).digest(), Buffer.from(stored, 'hex'));
  }
  return stored.startsWith('$argon2id$') && await verify(stored, password);
}

export async function authenticateSuperAdmin(username: string, password: string): Promise<SuperAdmin | null> {
  const { rows: [admin] } = await workspacePool().query<AdminPassword>(
    'SELECT id, username, password_hash, session_version AS "sessionVersion" FROM super_admins WHERE username = $1 AND enabled = true', [username],
  );
  if (!admin) return null;

  const legacy = /^[a-f0-9]{64}$/.test(admin.password_hash);
  if (!await verifyAdminPasswordHash(admin.password_hash, password)) return null;

  if (legacy) {
    const upgraded = await hashAdminPassword(password);
    // A concurrent password change must never be overwritten or authorize this login.
    const result = await workspacePool().query(
      `UPDATE super_admins SET password_hash = $1, updated_at = now(), last_login_at = now()
       WHERE id = $2 AND password_hash = $3 AND enabled = true AND session_version = $4`,
      [upgraded, admin.id, admin.password_hash, admin.sessionVersion],
    );
    if (!result.rowCount) return null;
  } else {
    const result = await workspacePool().query(
      'UPDATE super_admins SET last_login_at = now() WHERE id = $1 AND password_hash = $2 AND enabled = true AND session_version = $3',
      [admin.id, admin.password_hash, admin.sessionVersion],
    );
    if (!result.rowCount) return null;
  }
  return { id: admin.id, username: admin.username, sessionVersion: admin.sessionVersion };
}
