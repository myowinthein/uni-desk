import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { activeWorkspaceDirectory, workspacePlatformActivity } from '@/lib/workspace/metrics';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const configured = Boolean(process.env.WORKSPACE_DATABASE_URL);
  try {
    if (request.nextUrl.searchParams.has('directory')) {
      return workspaceJson({ workspaces: configured ? await activeWorkspaceDirectory() : [] });
    }
    return workspaceJson({ workspaces: configured ? await workspacePlatformActivity() : null });
  } catch (error) {
    return workspaceFailure(error);
  }
}
