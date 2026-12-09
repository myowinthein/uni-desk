import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { redis } from '@/lib/redis';

const WINDOW_SECONDS = 300;
const NETWORK_LIMIT = 8;
const ACCOUNT_LIMIT = 40;

// Reserve an attempt before checking credentials so concurrent requests share the same limit.
const reserve = `
  for i, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[i]) then return 1 end
  end
  for _, key in ipairs(KEYS) do
    if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[3]) end
  end
  return 0
`;

// Successful logins release their reservation. Expired windows are left alone.
const release = `
  for _, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or '0') > 0 then redis.call('DECR', key) end
  end
  return 0
`;

export async function reserveAdminLogin(request: Request) {
  const onVercel = process.env.VERCEL === '1';
  const environment = onVercel ? process.env.VERCEL_ENV ?? 'vercel' : 'local';
  const forwardedIp = onVercel ? request.headers.get('x-vercel-forwarded-for')?.trim() : undefined;
  const network = forwardedIp && isIP(forwardedIp) ? forwardedIp : 'unknown';
  const identity = createHash('sha256').update(network).digest('hex');
  const now = Math.floor(Date.now() / 1000);
  const window = Math.floor(now / WINDOW_SECONDS);
  const resetIn = WINDOW_SECONDS - now % WINDOW_SECONDS;
  const prefix = `limit:{admin-login:${environment}}:${window}`;
  // Uni Desk has one super-admin account, so the account budget also covers unknown usernames.
  const keys = [`${prefix}:network:${identity}`, `${prefix}:account`];
  const limited = await redis.eval<number[], number>(reserve, keys, [NETWORK_LIMIT, ACCOUNT_LIMIT, resetIn]);
  return { retryAfter: limited ? resetIn : 0, keys };
}

export async function releaseAdminLogin(keys: string[]) {
  await redis.eval<[], number>(release, keys, []);
}
