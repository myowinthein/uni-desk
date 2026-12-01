import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createDemoStudent } from './demo-profile';
import { LEADS_ALL_KEY, leadKey, redis, sessionMetaKey } from '@/lib/redis';
import type { LeadData, SessionMeta } from '@/lib/types';
import { ACTIVE_GUESTS_KEY, activeGuestExpiry, GUEST_HOUR_MS, GUEST_MAX_MS, guestExpiryOption } from './guest-lifetime';

export const GUEST_COOKIE = 'uni_desk_guest';
export const GUEST_COOKIE_MAX_AGE = GUEST_MAX_MS / 1000;
export { UUID_RE } from '@/lib/uuid';

type GuestToken = { guestId: string; maxExpiresAt: number };
type GuestAccess = { id: string; expiresAt?: number; maxExpiresAt?: number };

function tokenKey(token: string) {
  return `guest:token:${createHash('sha256').update(token).digest('hex')}`;
}

export async function createGuestIdentity() {
  const guestId = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresAt = now + GUEST_HOUR_MS;
  const maxExpiresAt = now + GUEST_MAX_MS;
  const { name, program } = createDemoStudent();
  const profile: LeadData = {
    guestId, name, email: '', phone: '', country: '', educationLevel: '',
    programOfInterest: program, intendedIntake: '', submittedAt: new Date(now).toISOString(),
    temporary: true,
  };
  const transaction = redis.multi();
  transaction.set(tokenKey(token), { guestId, maxExpiresAt }, guestExpiryOption(maxExpiresAt));
  transaction.set(leadKey(guestId), profile, guestExpiryOption(maxExpiresAt));
  transaction.zadd(LEADS_ALL_KEY, { score: now, member: guestId });
  transaction.zadd(ACTIVE_GUESTS_KEY, { score: expiresAt, member: guestId });
  await transaction.exec();
  return { guestId, token, expiresAt, maxExpiresAt };
}

export async function getGuestAccess(req: NextRequest): Promise<GuestAccess | null> {
  const token = req.cookies.get(GUEST_COOKIE)?.value;
  if (!token || !/^[\w-]{43}$/.test(token)) return null;
  const identity = await redis.get<string | GuestToken>(tokenKey(token));
  if (!identity) return null;
  if (typeof identity === 'string') return { id: identity };
  const expiresAt = await activeGuestExpiry(identity.guestId);
  return expiresAt ? { id: identity.guestId, expiresAt, maxExpiresAt: identity.maxExpiresAt } : null;
}

export async function getGuestId(req: NextRequest) {
  return (await getGuestAccess(req))?.id ?? null;
}

export function signInAsGuest() {
  return NextResponse.json({ error: 'Open chat again to start a guest session.' }, { status: 401 });
}

export function sessionNotFound() {
  return NextResponse.json({ error: 'Session not found' }, { status: 404 });
}

export async function checkGuestSession(req: NextRequest, id: string) {
  const guest = await getGuestAccess(req);
  if (!guest) return { denied: signInAsGuest() } as const;
  const meta = await redis.get<SessionMeta>(sessionMetaKey(id));
  if (meta?.guestId !== guest.id) return { denied: sessionNotFound() } as const;
  return { guestId: guest.id, expiresAt: guest.expiresAt } as const;
}

export async function getManagedGuestSession(id: string) {
  const meta = await redis.get<SessionMeta>(sessionMetaKey(id));
  const expiresAt = meta?.guestMaxExpiresAt ? await activeGuestExpiry(meta.guestId) : null;
  return { meta, expiresAt, expired: Boolean(meta?.guestMaxExpiresAt && !expiresAt) };
}
