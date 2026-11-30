import { NextResponse } from 'next/server';
import { redis } from '@/lib/redis';

const windows = [
  { scope: 'guest', seconds: 60, limit: 8 },
  { scope: 'site', seconds: 60, limit: 80 },
  { scope: 'site', seconds: 86400, limit: 600 },
] as const;

// Check every budget before counting the request. Expiration is set with the first increment.
const reserve = `
  local retryAfter = 0
  for index, key in ipairs(KEYS) do
    local limit = tonumber(ARGV[index * 2 - 1])
    local seconds = tonumber(ARGV[index * 2])
    if tonumber(redis.call('GET', key) or '0') >= limit then
      retryAfter = math.max(retryAfter, seconds)
    end
  end
  if retryAfter > 0 then return retryAfter end
  for index, key in ipairs(KEYS) do
    if redis.call('INCR', key) == 1 then
      redis.call('EXPIRE', key, ARGV[index * 2])
    end
  end
  return 0
`;

export async function checkGuestAiBudget(guestId: string) {
  const now = Math.floor(Date.now() / 1000);
  const keys = windows.map(({ scope, seconds }) => {
    const owner = scope === 'guest' ? guestId : 'site';
    return `limit:{guest-ai}:${owner}:${seconds}:${Math.floor(now / seconds)}`;
  });
  const args = windows.flatMap(({ limit, seconds }) => [limit, seconds - now % seconds]);
  const retryAfter = await redis.eval<number[], number>(reserve, keys, args);
  if (retryAfter > 0) {
    const message = retryAfter > 60
      ? 'The demo has reached today’s AI limit. Try again after the daily reset.'
      : 'The demo is receiving too many AI requests. Wait a moment and try again.';
    return NextResponse.json({ error: message, code: 'GUEST_AI_LIMIT' }, {
      status: 429,
      headers: { 'Retry-After': String(retryAfter) },
    });
  }
  return null;
}
