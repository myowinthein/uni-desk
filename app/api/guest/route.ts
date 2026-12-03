import type { NextRequest } from 'next/server';
import { createGuestIdentity, getGuestAccess, GUEST_COOKIE, GUEST_COOKIE_MAX_AGE, signInAsGuest } from '@/lib/guest-auth';
import { publishSessions } from '@/lib/pubsub';
import { extendGuest } from '@/lib/guest-lifetime';
import { workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

export async function POST(req: NextRequest) {
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open the demo to start a guest session.' }, 403);
  const existing = await getGuestAccess(req);
  if (existing?.expiresAt) return workspaceJson({ guestId: existing.id, expiresAt: existing.expiresAt, maxExpiresAt: existing.maxExpiresAt });

  const { guestId, token, expiresAt, maxExpiresAt } = await createGuestIdentity();
  await publishSessions({ kind: 'leads' }).catch(() => {});
  const response = workspaceJson({ guestId, expiresAt, maxExpiresAt });
  response.cookies.set(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
    path: '/',
    maxAge: GUEST_COOKIE_MAX_AGE,
  });
  return response;
}

export async function GET(req: NextRequest) {
  const guest = await getGuestAccess(req);
  if (!guest) return signInAsGuest();
  return workspaceJson({ guestId: guest.id, expiresAt: guest.expiresAt, maxExpiresAt: guest.maxExpiresAt });
}

export async function PATCH(req: NextRequest) {
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open the demo to extend your guest session.' }, 403);
  const session = await getGuestAccess(req);
  if (!session) return signInAsGuest();
  if (!session.maxExpiresAt) return workspaceJson({ error: 'This guest session cannot be extended.' }, 409);
  const expiresAt = await extendGuest(session.id, session.maxExpiresAt);
  if (!expiresAt) return workspaceJson({ error: 'This session cannot be extended further.' }, 409);
  return workspaceJson({ guestId: session.id, expiresAt, maxExpiresAt: session.maxExpiresAt });
}
