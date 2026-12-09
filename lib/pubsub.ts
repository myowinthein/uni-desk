import Redis from 'ioredis';

export function createSubscriber(): Redis {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    throw new Error('Missing REDIS_URL env var required for ioredis pub/sub');
  }
  return new Redis(redisUrl);
}
