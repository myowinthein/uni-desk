import { saveTimedGuestMessages } from '@/lib/timed-guest-chat';
import { NextRequest, NextResponse } from 'next/server';
import { redis, sessionMessagesKey, sessionModeKey, SESSIONS_ACTIVE_KEY } from '@/lib/redis';
import { verifyAdminToken } from '@/lib/admin-auth';
import { publishSession, publishSessions } from '@/lib/pubsub';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { UUID_RE, getManagedGuestSession } from '@/lib/guest-auth';
import { MAX_MESSAGE_LENGTH } from '@/lib/message-limits';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!(await verifyAdminToken(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = params;
  let text: unknown;
  let clientMessageId: unknown;
  let response: unknown;
  try {
    ({ text, clientMessageId, response } = await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!text || typeof text !== 'string' || text.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: 'Invalid text' }, { status: 400 });
  }

  if (clientMessageId !== undefined && (typeof clientMessageId !== 'string' || !UUID_RE.test(clientMessageId))) {
    return NextResponse.json({ error: 'Invalid message ID' }, { status: 400 });
  }

  const confirmed = (reply: SessionMessage, mode: SessionMode) => NextResponse.json(
    response === 'message' ? { message: reply, mode } : { ok: true },
  );

  const session = await getManagedGuestSession(id);
  if (session.expired) return NextResponse.json({ error: 'Conversation expired.' }, { status: 404 });

  const [messages, currentMode] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(id)),
    redis.get<SessionMode>(sessionModeKey(id)),
  ]);

  if (clientMessageId) {
    const saved = messages?.find((message) => message.role === 'admin' && message.clientMessageId === clientMessageId);
    if (saved) {
      return saved.text === text
        ? confirmed(saved, currentMode ?? 'human')
        : NextResponse.json({ error: 'Message ID already used' }, { status: 409 });
    }
  }

  const reply: SessionMessage = {
    role: 'admin', text, timestamp: new Date().toISOString(),
    ...(clientMessageId ? { clientMessageId } : {}),
  };
  const updated = [...(messages ?? []), reply];
  const mode = currentMode ?? 'human';
  const now = Date.now();

  if (session.meta?.guestMaxExpiresAt) {
    if (currentMode !== 'human' || !await saveTimedGuestMessages(
      id, session.meta.guestId, session.meta.guestMaxExpiresAt, 'human', messages?.length ?? 0, updated, true,
    )) {
      return NextResponse.json({ error: 'Take over the conversation or refresh before replying.' }, { status: 409 });
    }
  } else {
    await Promise.all([
      redis.set(sessionMessagesKey(id), updated),
      redis.set(sessionModeKey(id), mode),
      redis.zadd(SESSIONS_ACTIVE_KEY, { score: now, member: id }),
    ]);
  }
  await Promise.all([publishSession(id, { messages: updated, mode }), publishSessions({ kind: 'session', id: id })]);

  return confirmed(reply, mode);
}
