import { redis } from '@/lib/redis';

export const ACTIVE_GUESTS_KEY = 'guest:temporary:active';
export const GUEST_HOUR_MS = 3_600_000;
export const GUEST_MAX_MS = 4 * GUEST_HOUR_MS;

export type GuestLifetime = { expiresAt: number; maxExpiresAt: number };

export async function activeGuestExpiry(guestId: string) {
  const now = Date.now();
  const expiresAt = await redis.zscore(ACTIVE_GUESTS_KEY, guestId);
  return expiresAt !== null && expiresAt > now ? expiresAt : null;
}

export function activeGuestCount() {
  return redis.zcount(ACTIVE_GUESTS_KEY, Date.now() + 1, '+inf');
}

export async function activeGuestIds() {
  return new Set(await redis.zrange<string[]>(ACTIVE_GUESTS_KEY, Date.now() + 1, '+inf', { byScore: true }));
}

export async function extendGuest(guestId: string, maxExpiresAt: number) {
  const script = `
    local expiry = tonumber(redis.call('ZSCORE', KEYS[1], ARGV[1]) or '0')
    local maximum = tonumber(ARGV[3])
    if expiry <= tonumber(ARGV[2]) or expiry >= maximum then return 0 end
    local next = math.min(expiry + tonumber(ARGV[4]), maximum)
    redis.call('ZADD', KEYS[1], next, ARGV[1])
    return next
  `;
  return redis.eval<[string, number, number, number], number>(
    script, [ACTIVE_GUESTS_KEY], [guestId, Date.now(), maxExpiresAt, GUEST_HOUR_MS],
  );
}

export function guestExpiryOption(maxExpiresAt: number) {
  return { exat: Math.ceil(maxExpiresAt / 1000) };
}
