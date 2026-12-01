import { NextRequest, NextResponse } from 'next/server';
import { sessionChannel } from '@/lib/pubsub';
import { createChannelSSE, requestUntil } from '@/lib/sse';
import { checkGuestSession, UUID_RE } from '@/lib/guest-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID_RE.test(params.id)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }
  const access = await checkGuestSession(req, params.id);
  if (access.denied) return access.denied;
  return createChannelSSE(sessionChannel(params.id), access.expiresAt ? requestUntil(req, access.expiresAt) : req);
}
