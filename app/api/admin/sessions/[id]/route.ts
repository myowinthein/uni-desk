import { NextRequest, NextResponse } from 'next/server';
import { redis, sessionMessagesKey, sessionModeKey } from '@/lib/redis';
import { changeAdminGuestMode } from '@/lib/session-actions';
import { getManagedGuestSession, UUID_RE } from '@/lib/guest-auth';
import { workspaceSameOrigin } from '@/lib/workspace/http';
import { verifyAdminToken } from '@/lib/admin-auth';
import type { SessionMessage, SessionMode } from '@/lib/types';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!(await verifyAdminToken(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  const session = await getManagedGuestSession(id);
  if (session.expired) return NextResponse.json({ error: 'Conversation expired.' }, { status: 404 });
  const [messages, mode] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(id)),
    redis.get<SessionMode>(sessionModeKey(id)),
  ]);

  if (req.nextUrl.searchParams.get('view') === 'thread' && !session.meta && messages === null && mode === null) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }
  return NextResponse.json({ messages: messages ?? [], mode: mode ?? 'ai' }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!await verifyAdminToken(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!workspaceSameOrigin(req)) return NextResponse.json({ error: 'Open Uni Desk to end a chat.' }, { status: 403 });
  if (!UUID_RE.test(params.id)) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  const session = await getManagedGuestSession(params.id);
  if (!session.meta || session.expired) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  const denied = await changeAdminGuestMode(params.id, 'ended');
  return denied ? NextResponse.json({ error: 'Could not end the conversation.' }, { status: denied }) : NextResponse.json({ ok: true });
}
