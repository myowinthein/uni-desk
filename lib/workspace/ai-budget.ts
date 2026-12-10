import { NextResponse } from 'next/server';
import { redis } from '@/lib/redis';
import { RedisServiceError } from '@/lib/redis-error';

const windows = [
  { scope: 'workspace', seconds: 60, limit: 8 },
  { scope: 'site', seconds: 60, limit: 80 },
  { scope: 'site', seconds: 86400, limit: 600 },
] as const;

// Check every budget before counting the request. Expiration is set with the first increment.
const reserve = `
  if redis.call('GET', KEYS[1]) then return 0 end
  local retryAfter = 0
  for index = 2, #KEYS do
    local limit = tonumber(ARGV[index * 2 - 3])
    local seconds = tonumber(ARGV[index * 2 - 2])
    if tonumber(redis.call('GET', KEYS[index]) or '0') >= limit then
      retryAfter = math.max(retryAfter, seconds)
    end
  end
  if retryAfter > 0 then return retryAfter end
  for index = 2, #KEYS do
    if redis.call('INCR', KEYS[index]) == 1 then
      redis.call('EXPIRE', KEYS[index], ARGV[index * 2 - 2])
    end
  end
  redis.call('SET', KEYS[1], '1', 'EX', 14400)
  return 0
`;

export async function checkWorkspaceAiBudget(workspaceId: string, operationId = crypto.randomUUID()) {
  const now = Math.floor(Date.now() / 1000);
  const keys = windows.map(({ scope, seconds }) => {
    const owner = scope === 'workspace' ? `workspace:${workspaceId}` : 'site';
    // Keep the existing Redis prefix so rolling deployments share the same allowance.
    return `limit:{guest-ai}:${owner}:${seconds}:${Math.floor(now / seconds)}`;
  });
  const args = windows.flatMap(({ limit, seconds }) => [limit, seconds - now % seconds]);
  const reservation = `limit:{guest-ai}:reservation:${workspaceId}:${operationId}`;
  const retryAfter = await redis.eval<number[], number>(reserve, [reservation, ...keys], args);
  if (!Number.isSafeInteger(retryAfter) || retryAfter < 0) throw new RedisServiceError('command', true);
  if (retryAfter > 0) {
    const message = retryAfter > 60
      ? 'The demo has reached today’s AI limit. Try again after the daily reset.'
      : 'The demo is receiving too many AI requests. Wait a moment and try again.';
    return NextResponse.json({ error: message, code: 'WORKSPACE_AI_LIMIT' }, {
      status: 429,
      headers: { 'Retry-After': String(retryAfter) },
    });
  }
  return null;
}
