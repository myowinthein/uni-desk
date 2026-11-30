import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { redis, sessionMetaKey } from '@/lib/redis';
import type { SessionMeta } from '@/lib/types';

export const GUEST_COOKIE = 'uni_desk_guest';
export const GUEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function tokenKey(token: string) {
  return `guest:token:${createHash('sha256').update(token).digest('hex')}`;
}

export async function createGuestIdentity() {
  const guestId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  await redis.set(tokenKey(token), guestId, { ex: GUEST_COOKIE_MAX_AGE });
  return { guestId, token };
}

export async function getGuestId(req: NextRequest) {
  const token = req.cookies.get(GUEST_COOKIE)?.value;
  if (!token || !/^[\w-]{43}$/.test(token)) return null;
  return redis.get<string>(tokenKey(token));
}

export function signInAsGuest() {
  return NextResponse.json({ error: 'Open chat again to start a guest session.' }, { status: 401 });
}

export function sessionNotFound() {
  return NextResponse.json({ error: 'Session not found' }, { status: 404 });
}

export async function checkGuestSession(req: NextRequest, id: string) {
  const guestId = await getGuestId(req);
  if (!guestId) return { denied: signInAsGuest() } as const;

  const meta = await redis.get<SessionMeta>(sessionMetaKey(id));
  if (meta?.guestId !== guestId) return { denied: sessionNotFound() } as const;
  return { guestId } as const;
}
