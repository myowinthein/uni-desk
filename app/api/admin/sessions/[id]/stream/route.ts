import { getManagedGuestSession } from '@/lib/guest-auth';
import { NextRequest } from 'next/server';
import { sessionChannel } from '@/lib/pubsub';
import { createChannelSSE, requestUntil } from '@/lib/sse';
import { verifyAdminToken } from '@/lib/admin-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await verifyAdminToken(req))) {
    return new Response('Unauthorized', { status: 401 });
  }
  const session = await getManagedGuestSession(params.id);
  if (session.expired) return new Response('Conversation expired', { status: 404 });
  return createChannelSSE(sessionChannel(params.id), session.expiresAt ? requestUntil(req, session.expiresAt) : req, () => verifyAdminToken(req));
}
