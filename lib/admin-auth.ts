import { NextRequest } from 'next/server';
import { redis, adminSessionKey } from '@/lib/redis';
import { findSuperAdmin } from '@/lib/super-admin';
import { UUID_RE } from '@/lib/uuid';
import { WorkspaceDatabaseError } from '@/lib/workspace/database-error.mjs';
import { RedisServiceError } from '@/lib/redis-error';

export async function adminSessionAccount(token: string | undefined) {
  if (!token) return null;
  const session = await redis.get<unknown>(adminSessionKey(token));
  // Legacy sessions can only be resolved by the username they were issued for.
  if (typeof session === 'string') {
    const admin = await findSuperAdmin({ username: session });
    return admin?.sessionVersion === 0 ? admin : null;
  }
  if (!session || typeof session !== 'object' || !('username' in session) || typeof session.username !== 'string'
    || !('adminId' in session) || typeof session.adminId !== 'string' || !UUID_RE.test(session.adminId)
    || !('version' in session) || !Number.isInteger(session.version)) return null;
  const admin = await findSuperAdmin({ id: session.adminId });
  return admin?.id === session.adminId && admin.sessionVersion === session.version ? admin : null;
}

export async function verifyAdminToken(req: NextRequest): Promise<boolean> {
  return verifyAdminSession(req.cookies.get('admin_token')?.value);
}

export async function verifyAdminSession(token: string | undefined): Promise<boolean> {
  try {
    return Boolean(await adminSessionAccount(token));
  } catch (error) {
    if (error instanceof WorkspaceDatabaseError || error instanceof RedisServiceError) throw error;
    return false;
  }
}
