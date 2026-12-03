import { redis, LEADS_ALL_KEY, leadKey, sessionMetaKey, sessionModeKey, sessionMessagesKey, SESSIONS_ACTIVE_KEY, guestSessionsKey, sessionModelKey } from '@/lib/redis';
import { publishSession, publishSessions } from '@/lib/pubsub';
import { ACTIVE_GUESTS_KEY } from '@/lib/guest-lifetime';
import type { SessionMessage, SessionMeta, SessionMode } from '@/lib/types';

export const guestHandoffKey = (id: string) => `session:${id}:handoffs`;

export async function setTimedGuestMode(id: string, meta: SessionMeta, mode: SessionMode, from?: SessionMode) {
  const result = await redis.eval<[string, number, SessionMode, string, number], number>(
    `local expiry = tonumber(redis.call('ZSCORE', KEYS[1], ARGV[1]) or '0')
     if expiry <= tonumber(ARGV[2]) or not redis.call('GET', KEYS[2]) then return -1 end
     local current = redis.call('GET', KEYS[3]) or 'ai'
     if current == ARGV[3] then return 0 end
     if current == 'ended' or (ARGV[4] ~= '' and current ~= ARGV[4]) then return -2 end
     redis.call('SET', KEYS[3], ARGV[3], 'EXAT', ARGV[5])
     if ARGV[3] == 'human' then
       redis.call('INCR', KEYS[4])
       redis.call('EXPIREAT', KEYS[4], ARGV[5])
     end
     return 1`,
    [ACTIVE_GUESTS_KEY, sessionMetaKey(id), sessionModeKey(id), guestHandoffKey(id)],
    [meta.guestId, Date.now(), mode, from ?? '', Math.ceil(meta.guestMaxExpiresAt! / 1000)],
  );
  if (result !== 1) return result;
  const [messages, latestMode] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(id)),
    redis.get<SessionMode>(sessionModeKey(id)),
  ]);
  if (latestMode) await Promise.all([publishSession(id, { messages: messages ?? [], mode: latestMode }), publishSessions({ kind: 'session', id: id, queueChanged: true })]);
  return result;
}

export async function saveTimedGuestMessages(
  id: string, guestId: string, maxExpiresAt: number, mode: SessionMode, previousLength: number, messages: SessionMessage[], touch: boolean,
) {
  return redis.eval<(string | number)[], number>(
    `local expiry = tonumber(redis.call('ZSCORE', KEYS[1], ARGV[1]) or '0')
     if expiry <= tonumber(ARGV[2]) then return 0 end
     local meta = redis.call('GET', KEYS[2])
     if not meta or cjson.decode(meta).guestId ~= ARGV[1] then return 0 end
     local mode = redis.call('GET', KEYS[3]) or 'ai'
     if mode ~= ARGV[3] then return 0 end
     local messages = redis.call('GET', KEYS[4])
     if (messages and #cjson.decode(messages) or 0) ~= tonumber(ARGV[4]) then return 0 end
     redis.call('SET', KEYS[4], ARGV[5], 'EXAT', ARGV[6])
     if ARGV[7] == '1' then
       redis.call('ZADD', KEYS[5], ARGV[2], ARGV[8])
       redis.call('ZADD', KEYS[6], ARGV[2], ARGV[8])
       redis.call('EXPIREAT', KEYS[6], tonumber(ARGV[6]) + 172800)
     end
     return 1`,
    [ACTIVE_GUESTS_KEY, sessionMetaKey(id), sessionModeKey(id), sessionMessagesKey(id), SESSIONS_ACTIVE_KEY, guestSessionsKey(guestId)],
    [guestId, Date.now(), mode, previousLength, JSON.stringify(messages), Math.ceil(maxExpiresAt / 1000), Number(touch), id],
  );
}

export async function cleanupExpiredGuests() {
  const now = Date.now();
  const ids = await redis.zrange<string[]>(ACTIVE_GUESTS_KEY, '-inf', now, { byScore: true, count: 100, offset: 0 });
  if (!ids.length) return 0;
  for (const id of ids) {
    const sessions = await redis.zrange<string[]>(guestSessionsKey(id), 0, -1);
    const keys = sessions.flatMap((session) => [
      sessionMetaKey(session), sessionModeKey(session), sessionMessagesKey(session), sessionModelKey(session), guestHandoffKey(session),
    ]);
    await redis.eval<(string | number)[], number>(
      `local expiry = redis.call('ZSCORE', KEYS[1], ARGV[1])
       if not expiry or tonumber(expiry) > tonumber(ARGV[2]) then return 0 end
       redis.call('ZREM', KEYS[1], ARGV[1])
       redis.call('ZREM', KEYS[2], ARGV[1])
       for i = 4, #KEYS do redis.call('DEL', KEYS[i]) end
       for i = 3, #ARGV do redis.call('ZREM', KEYS[3], ARGV[i]) end
       return 1`,
      [ACTIVE_GUESTS_KEY, LEADS_ALL_KEY, SESSIONS_ACTIVE_KEY, leadKey(id), guestSessionsKey(id), ...keys],
      [id, now, ...sessions],
    );
  }
  return ids.length;
}
