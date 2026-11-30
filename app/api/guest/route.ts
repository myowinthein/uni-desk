import { NextResponse, type NextRequest } from 'next/server';
import { createGuestIdentity, getGuestId, GUEST_COOKIE, GUEST_COOKIE_MAX_AGE } from '@/lib/guest-auth';

export async function POST(req: NextRequest) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ error: 'Open the demo to start a guest session.' }, { status: 403 });
  }

  const existing = await getGuestId(req);
  if (existing) return NextResponse.json({ guestId: existing });

  const { guestId, token } = await createGuestIdentity();
  const response = NextResponse.json({ guestId });
  response.cookies.set(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
    path: '/',
    maxAge: GUEST_COOKIE_MAX_AGE,
  });
  return response;
}
