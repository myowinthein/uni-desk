import { NextRequest, NextResponse } from 'next/server';

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname === '/sources') {
    return NextResponse.redirect(new URL('/admin/sources', req.url));
  }

  if (pathname === '/admin/login' || pathname === '/api/admin/login' || (pathname === '/api/admin/passkeys' && req.method === 'POST')) {
    return NextResponse.next();
  }

  const token = req.cookies.get('admin_token')?.value;
  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/admin/login', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/sources', '/admin/:path*', '/api/admin/:path*'],
};
