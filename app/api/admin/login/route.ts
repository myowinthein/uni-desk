import { NextRequest, NextResponse } from 'next/server';
import { issueAdminSession } from '@/lib/admin-login';
import { releaseAdminLogin, reserveAdminLogin } from '@/lib/admin-login-limit';
import { authenticateSuperAdmin } from '@/lib/admin-password';
import { workspaceSameOrigin } from '@/lib/workspace/http';

export async function POST(req: NextRequest) {
  if (!workspaceSameOrigin(req)) return NextResponse.json({ error: 'Open Uni Desk to sign in.' }, { status: 403 });
  let username: unknown, password: unknown;
  try {
    ({ username, password } = (await req.json()) as { username: unknown; password: unknown });
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (typeof username !== 'string' || typeof password !== 'string') {
    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  }

  try {
    const { retryAfter, keys } = await reserveAdminLogin(req);
    if (retryAfter) return NextResponse.json({ error: 'Too many sign-in attempts. Wait a few minutes and try again.' }, {
      status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'private, no-store' },
    });
    let invalidCredentials = false;
    try {
      const admin = await authenticateSuperAdmin(username, password);
      invalidCredentials = !admin;
      return admin ? await issueAdminSession(req, admin) : NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    } finally {
      if (!invalidCredentials) await releaseAdminLogin(keys).catch(() => {});
    }
  } catch {
    return NextResponse.json({ error: 'Admin sign-in is temporarily unavailable. Try again.' }, { status: 503 });
  }
}
