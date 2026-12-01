import { NextRequest, NextResponse } from 'next/server';
import { issueAdminSession, validAdminPassword } from '@/lib/admin-login';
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

  const expectedUsername = process.env.ADMIN_USERNAME;
  const expectedHash = process.env.ADMIN_PASSWORD_HASH;

  if (!expectedUsername || !expectedHash) {
    return NextResponse.json({ error: 'Admin not configured' }, { status: 500 });
  }

  if (!validAdminPassword(username, password)) return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  return issueAdminSession(req, username);
}
