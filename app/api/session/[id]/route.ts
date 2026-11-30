import { NextRequest, NextResponse } from 'next/server';
import { redis, sessionMessagesKey, sessionModeKey } from '@/lib/redis';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { checkGuestSession, UUID_RE } from '@/lib/guest-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const { id } = params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }
  const access = await checkGuestSession(req, id);
  if (access.denied) return access.denied;
  const [messages, mode] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(id)),
    redis.get<SessionMode>(sessionModeKey(id)),
  ]);
  return NextResponse.json({ messages: messages ?? [], mode: mode ?? 'ai' });
}
