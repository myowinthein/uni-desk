import { NextRequest } from 'next/server';
import { redis, adminSessionKey } from '@/lib/redis';
import { findSuperAdmin } from '@/lib/super-admin';

export async function adminSessionAccount(token: string | undefined) {
  if (!token) return null;
  const session = await redis.get<unknown>(adminSessionKey(token));
  // Existing username-only sessions remain valid until the first deliberate revocation.
  if (typeof session === 'string') {
    const admin = await findSuperAdmin(session);
    return admin?.sessionVersion === 0 ? admin : null;
  }
  if (!session || typeof session !== 'object' || !('username' in session) || typeof session.username !== 'string'
    || !('adminId' in session) || typeof session.adminId !== 'string'
    || !('version' in session) || !Number.isInteger(session.version)) return null;
  const admin = await findSuperAdmin(session.username);
  return admin?.id === session.adminId && admin.sessionVersion === session.version ? admin : null;
}

export async function verifyAdminToken(req: NextRequest): Promise<boolean> {
  return verifyAdminSession(req.cookies.get('admin_token')?.value);
}

export async function verifyAdminSession(token: string | undefined): Promise<boolean> {
  try {
    return Boolean(await adminSessionAccount(token));
  } catch {
    return false;
  }
}
