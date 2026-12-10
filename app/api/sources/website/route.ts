import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { websiteImportAction, websiteImportStatus } from '@/lib/website-import';
import { adminAuthorizationFailure, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  try { return await websiteImportStatus(null); } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk before importing a website.' }, 403);
  try { return await websiteImportAction(request, null); } catch (error) { return workspaceFailure(error); }
}
