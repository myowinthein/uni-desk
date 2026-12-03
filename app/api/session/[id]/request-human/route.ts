import { setTimedGuestMode } from '@/lib/timed-guest-chat';
import { NextRequest, NextResponse } from 'next/server';
import { redis, sessionModeKey, sessionMessagesKey } from '@/lib/redis';
import { publishSession, publishSessions } from '@/lib/pubsub';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { checkGuestSession, getManagedGuestSession, sessionNotFound, UUID_RE } from '@/lib/guest-auth';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!UUID_RE.test(params.id)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }

  const access = await checkGuestSession(req, params.id);
  if (access.denied) return access.denied;
  const body = await req.json().catch(() => null) as { guestId?: string } | null;
  if (body?.guestId && body.guestId !== access.guestId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (access.expiresAt !== undefined) {
    const { meta } = await getManagedGuestSession(params.id);
    if (!meta) return sessionNotFound();
    const result = await setTimedGuestMode(params.id, meta, 'requested', 'ai');
    if (result < 0) return NextResponse.json({ error: 'This conversation changed. Refresh and try again.' }, { status: result === -1 ? 404 : 409 });
    return NextResponse.json({ ok: true });
  }
  const [current, messages] = await Promise.all([
    redis.get<SessionMode>(sessionModeKey(params.id)),
    redis.get<SessionMessage[]>(sessionMessagesKey(params.id)),
  ]);

  if (!current || current === 'ai') {
    await redis.set(sessionModeKey(params.id), 'requested');
    await Promise.all([publishSession(params.id, { messages: messages ?? [], mode: 'requested' }), publishSessions({ kind: 'session', id: params.id, queueChanged: true })]);
  }
  return NextResponse.json({ ok: true });
}
