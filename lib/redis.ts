import { Redis } from '@upstash/redis';
import { classifyRedisError, RedisServiceError } from './redis-error';

const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
let client: Redis | undefined;

function redisClient() {
  if (!url || !token) throw new RedisServiceError('configuration');
  try {
    client ??= new Redis({ url, token, retry: { retries: 0 }, signal: () => AbortSignal.timeout(2500) });
    return client;
  } catch {
    throw new RedisServiceError('configuration');
  }
}

async function redisOperation<T>(name: string, readOnly: boolean, run: () => Promise<T>): Promise<T> {
  try { return await run(); }
  catch (raw) {
    let error = classifyRedisError(raw, !readOnly);
    if (readOnly && (error.issue === 'temporary' || error.issue === 'busy')) {
      await new Promise(resolve => setTimeout(resolve, 250 + Math.random() * 150));
      try { return await run(); }
      catch (retryError) { error = classifyRedisError(retryError, false); }
    }
    console.warn('Redis operation failed', { name, issue: error.issue, outcomeUnknown: error.outcomeUnknown });
    throw error;
  }
}

export const redis: Pick<Redis, 'get' | 'mget' | 'getdel' | 'set' | 'del' | 'eval' | 'publish'> = {
  get: key => redisOperation('get', true, () => redisClient().get(key)),
  mget: (...keys) => redisOperation('mget', true, () => redisClient().mget(...keys)),
  getdel: key => redisOperation('getdel', false, () => redisClient().getdel(key)),
  set: (key, value, options) => redisOperation('set', false, () => redisClient().set(key, value, options)),
  del: (...keys) => redisOperation('del', false, () => redisClient().del(...keys)),
  eval: (script, keys, args) => redisOperation('eval', false, () => redisClient().eval(script, keys, args)),
  publish: (channel, message) => redisOperation('publish', false, () => redisClient().publish(channel, message)),
};

export const SOURCES_KEY = 'sources:list';
export const adminSessionKey = (token: string) => `admin:session:${token}`;
