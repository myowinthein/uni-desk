import type { NextRequest } from 'next/server';
import { listPlatformSources } from '@/lib/source-catalog';
import { removePlatformSource, setPlatformSourceEnabled } from '@/lib/source-catalog-admin';
import { verifyAdminToken } from '@/lib/admin-auth';
import { adminAuthorizationFailure, workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

type Params = { params: { id: string } };

export async function PATCH(req: NextRequest, { params }: Params) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open Uni Desk before changing sources.' }, 403);
  try {
    const body = await workspaceBody(req, 1024);
    if (typeof body?.enabled !== 'boolean') return workspaceJson({ error: 'Choose whether to use this source in AI answers.' }, 400);
    const change = await setPlatformSourceEnabled(params.id, body.enabled);
    return workspaceJson(body.response === 'changes' ? change : await listPlatformSources());
  } catch (error) {
    return workspaceFailure(error);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open Uni Desk before changing sources.' }, 403);
  try {
    const target = (await listPlatformSources()).find(source => source.id === params.id);
    if (!target) return workspaceJson({ error: 'Source not found' }, 404);
    const change = await removePlatformSource(target);
    return workspaceJson(req.nextUrl.searchParams.get('response') === 'changes' ? change : await listPlatformSources());
  } catch (error) {
    return workspaceFailure(error);
  }
}
