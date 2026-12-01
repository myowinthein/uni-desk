import { randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { redis } from '@/lib/redis';
import { UUID_RE } from '@/lib/uuid';
import { workspaceSameOrigin, workspaceJson, workspaceFailure } from '@/lib/workspace/http';
import { activeWorkspace, assistKey, auditWorkspaceAction, hashSupportToken, rootWorkspaceId } from '@/lib/workspace/support';

async function changeAssist(request: NextRequest, enable: boolean) {
  try {
    if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
    if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to assist a workspace.' }, 403);
    const id = rootWorkspaceId(request);
    if (!id || !UUID_RE.test(id)) return workspaceJson({ error: 'Workspace not found.' }, 404);
    const key = assistKey(request, id);
    if (!enable) {
      await redis.del(key);
      await auditWorkspaceAction(request, id, 'stop assist');
      return workspaceJson({ ok: true });
    }
    const workspace = await activeWorkspace(id);
    if (!workspace) return workspaceJson({ error: 'This workspace has expired.' }, 404);
    const expiresAt = Math.min(workspace.expiresAt.getTime(), Date.now() + 15 * 60_000);
    const token = randomBytes(32).toString('base64url');
    await redis.set(key, hashSupportToken(token), { px: Math.max(1, expiresAt - Date.now()) });
    await auditWorkspaceAction(request, id, 'start assist');
    return workspaceJson({ expiresAt, token });
  } catch (error) {
    return workspaceFailure(error);
  }
}

export const POST = (request: NextRequest) => changeAssist(request, true);
export const DELETE = (request: NextRequest) => changeAssist(request, false);
