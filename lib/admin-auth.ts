import { NextRequest } from 'next/server';
import { redis, adminSessionKey } from '@/lib/redis';

export async function verifyAdminToken(req: NextRequest): Promise<boolean> {
  return verifyAdminSession(req.cookies.get('admin_token')?.value);
}

export async function verifyAdminSession(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const username = await redis.get<string>(adminSessionKey(token));
  return username !== null;
}
