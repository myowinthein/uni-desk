import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { adminSessionAccount, verifyAdminToken } from '@/lib/admin-auth';
import { adminSessionKey, redis } from '@/lib/redis';
import { UUID_RE } from '@/lib/uuid';
import { workspacePool } from './db';

export function assistKey(request: NextRequest, workspaceId: string) {
  const token = request.cookies.get('admin_token')?.value ?? '';
  return `${adminSessionKey(token)}:assist:${workspaceId}`;
}

export function hashSupportToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function activeWorkspace(workspaceId: string) {
  if (!UUID_RE.test(workspaceId)) return null;
  const { rows } = await workspacePool().query<{ expiresAt: Date }>(
    'SELECT expires_at AS "expiresAt" FROM workspace_temporary_session WHERE owner_id = $1 AND expires_at > now()',
    [workspaceId],
  );
  return rows[0] ?? null;
}

export function rootWorkspaceId(request: NextRequest) {
  return request.nextUrl.searchParams.get('workspace');
}

export async function canViewWorkspace(request: NextRequest, workspaceId: string) {
  if (!await verifyAdminToken(request)) return null;
  return activeWorkspace(workspaceId);
}

export async function auditWorkspaceAction(request: NextRequest, workspaceId: string, action: string) {
  const token = request.cookies.get('admin_token')?.value ?? '';
  const admin = await adminSessionAccount(token);
  console.info('Workspace support action', { actor: admin?.username, workspaceId, action, at: new Date().toISOString() });
}
