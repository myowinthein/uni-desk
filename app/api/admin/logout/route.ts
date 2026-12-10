import { NextRequest, NextResponse } from 'next/server';
import { redis, adminSessionKey } from '@/lib/redis';
import { verifyAdminToken } from '@/lib/admin-auth';
import { adminAuthorizationFailure, workspaceFailure } from '@/lib/workspace/http';

export async function POST(req: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;
  const token = req.cookies.get('admin_token')?.value;
  try { if (token) await redis.del(adminSessionKey(token)); }
  catch (error) { return workspaceFailure(error); }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete('admin_token');
  return res;
}
