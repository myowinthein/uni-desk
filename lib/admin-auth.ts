import { NextRequest } from 'next/server';
import { redis, adminSessionKey } from '@/lib/redis';
import { findSuperAdmin } from '@/lib/super-admin';

export async function adminSessionAccount(token: string | undefined) {
  if (!token) return null;
  const username = await redis.get<string>(adminSessionKey(token));
  return username ? findSuperAdmin(username) : null;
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
