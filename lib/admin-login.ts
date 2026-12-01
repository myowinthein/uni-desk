import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { adminSessionKey, redis } from '@/lib/redis';

export function validAdminPassword(username: string, password: string) {
  const expected = process.env.ADMIN_PASSWORD_HASH;
  if (username !== process.env.ADMIN_USERNAME || !expected || !/^[a-f0-9]{64}$/.test(expected)) return false;
  return timingSafeEqual(createHash('sha256').update(password).digest(), Buffer.from(expected, 'hex'));
}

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
