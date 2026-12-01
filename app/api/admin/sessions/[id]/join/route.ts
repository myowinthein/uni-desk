import { getManagedGuestSession } from '@/lib/guest-auth';
import { setTimedGuestMode } from '@/lib/timed-guest-chat';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { setSessionMode } from '@/lib/session-actions';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await verifyAdminToken(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const session = await getManagedGuestSession(params.id);
  if (session.expired) return NextResponse.json({ error: 'Conversation expired.' }, { status: 404 });
  if (session.meta?.guestMaxExpiresAt) {
    const result = await setTimedGuestMode(params.id, session.meta, 'human');
    if (result < 0) return NextResponse.json({ error: 'This conversation is closed.' }, { status: result === -1 ? 404 : 409 });
  } else {
    await setSessionMode(params.id, 'human');
  }
  return NextResponse.json({ ok: true });
}
