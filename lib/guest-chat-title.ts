import { redis, sessionMetaKey } from './redis';
import type { SessionMeta } from './types';

export async function updateGuestChatTitle(
  id: string,
  expected: Pick<SessionMeta, 'guestId' | 'createdAt' | 'title'>,
  title: string,
) {
  const changed = await redis.eval<string[], number>(
    `local stored = redis.call('GET', KEYS[1])
     if not stored then return 0 end
     local meta = cjson.decode(stored)
     if meta.guestId ~= ARGV[1] or meta.createdAt ~= ARGV[2] or meta.title ~= ARGV[3] then return 0 end
     meta.title = ARGV[4]
     redis.call('SET', KEYS[1], cjson.encode(meta), 'KEEPTTL')
     return 1`,
    [sessionMetaKey(id)], [expected.guestId, expected.createdAt, expected.title, title],
  );
  return changed === 1;
}
