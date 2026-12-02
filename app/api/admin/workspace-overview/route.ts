import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { workspaceDirectory } from '@/lib/workspace/metrics';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';
import { activeGuestIds } from '@/lib/guest-lifetime';

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const configured = Boolean(process.env.WORKSPACE_DATABASE_URL);
  try {
    if (request.nextUrl.searchParams.has('directory')) {
      return workspaceJson({ workspaces: configured ? await workspaceDirectory() : [] });
    }
    const [guests, workspaces] = await Promise.all([
      activeGuestIds(),
      configured ? workspaceDirectory() : null,
    ]);
    return workspaceJson({ activeGuests: guests.size, workspaces });
  } catch (error) {
    return workspaceFailure(error);
  }
}
