import { createHash } from 'node:crypto';
import { Redis } from '@upstash/redis';
import { VectorServiceError } from './vector-index.mjs';

export const answerCacheNamespace = 'workspace-answer-cache';

/** @param {string} value */
export function answerCacheHash(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** @param {string} ownerId */
export function answerCacheKeys(ownerId) {
  const workspace = answerCacheHash(ownerId);
  return { prefix: workspace + ':', redisKey: 'workspace:answers:' + workspace };
}

/** @type {Redis | undefined} */
let redis;

export function answerCacheRedis() {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  redis ??= new Redis({ url, token, retry: { retries: 0 }, signal: () => AbortSignal.timeout(500) });
  return redis;
}

/** @param {string} ownerId @param {import('@upstash/vector').Index | null} vectorIndex */
export async function deleteWorkspaceAnswerCache(ownerId, vectorIndex) {
  const { prefix, redisKey } = answerCacheKeys(ownerId);
  const redis = answerCacheRedis();
  if (!redis || !vectorIndex) throw new Error('Workspace answer cache is unavailable.');
  await redis.del(redisKey);
  const vector = vectorIndex.namespace(answerCacheNamespace);
  // Verify removal even if Upstash applied the delete and the response was lost.
  await vector.delete({ prefix }).catch(() => {});
  try {
    const result = await vector.range({ cursor: '0', limit: 1, prefix });
    if (result.vectors.length) throw new Error('Workspace answer vectors still exist.');
  } catch (error) {
    if (!(error instanceof VectorServiceError && error.issue === 'missing')) throw error;
  }
}
