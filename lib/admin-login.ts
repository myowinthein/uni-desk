import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { adminSessionKey, redis } from '@/lib/redis';
import type { SuperAdmin } from '@/lib/super-admin';

export async function issueAdminSession(request: NextRequest, admin: SuperAdmin, data: Record<string, unknown> = { ok: true }) {
  const token = randomBytes(32).toString('hex');
  await redis.set(adminSessionKey(token), { adminId: admin.id, username: admin.username, version: admin.sessionVersion }, { ex: 86400 });
  const response = NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  response.cookies.set('admin_token', token, {
    httpOnly: true, sameSite: 'lax', maxAge: 86400, path: '/',
    secure: request.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
  });
  return response;
}
