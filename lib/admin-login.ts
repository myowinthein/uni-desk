import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { adminSessionKey, redis } from '@/lib/redis';

export async function issueAdminSession(request: NextRequest, username: string) {
  const token = randomBytes(32).toString('hex');
  await redis.set(adminSessionKey(token), username, { ex: 86400 });
  const response = NextResponse.json({ ok: true });
  response.cookies.set('admin_token', token, {
    httpOnly: true, sameSite: 'lax', maxAge: 86400, path: '/',
    secure: request.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
  });
  return response;
}
