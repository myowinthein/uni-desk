import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { websiteImportAction, websiteImportStatus } from '@/lib/website-import';
import { workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!(await verifyAdminToken(request))) return workspaceJson({ error: 'Unauthorized' }, 401);
  try { return await websiteImportStatus(null); } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminToken(request))) return workspaceJson({ error: 'Unauthorized' }, 401);
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk before importing a website.' }, 403);
  try { return await websiteImportAction(request, null); } catch (error) { return workspaceFailure(error); }
}
