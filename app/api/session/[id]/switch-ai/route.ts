import { getManagedGuestSession } from '@/lib/guest-auth';
import { setTimedGuestMode } from '@/lib/timed-guest-chat';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { setSessionMode } from '@/lib/session-actions';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!UUID_RE.test(params.id)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }
  if (!(await verifyAdminToken(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const session = await getManagedGuestSession(params.id);
  if (session.expired) return NextResponse.json({ error: 'Conversation expired.' }, { status: 404 });
  if (session.meta?.guestMaxExpiresAt) {
    const result = await setTimedGuestMode(params.id, session.meta, 'ai');
    if (result < 0) return NextResponse.json({ error: 'This conversation is closed.' }, { status: result === -1 ? 404 : 409 });
  } else {
    await setSessionMode(params.id, 'ai');
  }
  return NextResponse.json({ ok: true });
}
