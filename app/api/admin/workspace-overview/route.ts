import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { activeWorkspaceDirectory, workspaceDirectory } from '@/lib/workspace/metrics';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';
import { activeGuestCount } from '@/lib/guest-lifetime';

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const configured = Boolean(process.env.WORKSPACE_DATABASE_URL);
  try {
    if (request.nextUrl.searchParams.has('directory')) {
      return workspaceJson({ workspaces: configured ? await activeWorkspaceDirectory() : [] });
    }
    const [guests, workspaces] = await Promise.all([
      activeGuestCount(),
      configured ? workspaceDirectory() : null,
    ]);
    return workspaceJson({ activeGuests: guests, workspaces });
  } catch (error) {
    return workspaceFailure(error);
  }
}
