import { type NextRequest, NextResponse } from 'next/server';
import { workspaceAuth } from '@/lib/workspace/auth';
import { workspaceBody, workspaceBodyText, workspaceFailure } from '@/lib/workspace/http';

const authPath = '/api/workspace/auth/';

export async function POST(request: NextRequest) {
  const path = request.nextUrl.pathname.slice(authPath.length);
  if (path !== 'sign-in/magic-link' && path !== 'sign-out' && path !== 'complete') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const auth = workspaceAuth();
  if (!auth) return NextResponse.json({ error: 'Workspace sign-in is unavailable.' }, { status: 503 });
  const origin = auth.options.baseURL as string;
  const sourceOrigin = request.headers.get('origin');
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (sourceOrigin && sourceOrigin !== origin)) {
    return NextResponse.json({ error: 'Open Uni Desk to sign in.' }, { status: 403 });
  }

  try {
    if (path === 'sign-out') return auth.handler(request);

    const headers = new Headers(request.headers);
    headers.delete('Content-Length');
    if (path === 'sign-in/magic-link') {
      const body = await workspaceBody(request, 2048);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!email || email.length > 254) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
      headers.set('Content-Type', 'application/json');
      return auth.handler(new Request(new URL(authPath + path, origin), {
        method: 'POST',
        headers,
        body: JSON.stringify({ email, callbackURL: '/workspace', errorCallbackURL: '/workspace/sign-in' }),
      }));
    }

    const token = new URLSearchParams(await workspaceBodyText(request, 1024)).get('token');
    if (!token || !/^[a-zA-Z0-9_-]{16,128}$/.test(token)) {
      return NextResponse.redirect(new URL('/workspace/sign-in?error=link', origin), 303);
    }
    const verify = new URL(`${authPath}magic-link/verify`, origin);
    verify.search = new URLSearchParams({ token, callbackURL: '/workspace', errorCallbackURL: '/workspace/sign-in' }).toString();
    const response = await auth.handler(new Request(verify, { headers }));
    const location = response.headers.get('Location');
    if (!location) return NextResponse.redirect(new URL('/workspace/sign-in?error=link', origin), 303);
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set('Cache-Control', 'private, no-store');
    return new Response(null, { status: 303, headers: responseHeaders });
  } catch (error) {
    return workspaceFailure(error);
  }
}
