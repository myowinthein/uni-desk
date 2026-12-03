import { redis, sessionModeKey, sessionMessagesKey } from './redis';
import { publishSession, publishSessions } from './pubsub';
import type { SessionMessage, SessionMode } from './types';

export async function setSessionMode(id: string, mode: SessionMode) {
  const [, messages] = await Promise.all([
    redis.set(sessionModeKey(id), mode),
    redis.get<SessionMessage[]>(sessionMessagesKey(id)),
  ]);
  await Promise.all([
    publishSession(id, { messages: messages ?? [], mode }),
    publishSessions({ kind: 'session', id: id, queueChanged: true }),
  ]);
}

export async function changeAdminGuestMode(id: string, mode: SessionMode) {
  const { getManagedGuestSession } = await import('./guest-auth');
  const { expired, meta } = await getManagedGuestSession(id);
  if (expired) return 404;
  if (meta?.guestMaxExpiresAt) {
    const { setTimedGuestMode } = await import('./timed-guest-chat');
    const result = await setTimedGuestMode(id, meta, mode);
    if (result === -1) return 404;
    if (result === -2) return 409;
  } else {
    await setSessionMode(id, mode);
  }
  return null;
}
