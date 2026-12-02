import type { NextRequest } from 'next/server';
import { createChannelSSE, requestUntil } from '@/lib/sse';
import { workspaceChannel } from '@/lib/workspace/events';
import { withWorkspace } from '@/lib/workspace/http';
import { verifyAdminToken } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId, _email, expiresAt, support) => {
    return createChannelSSE(workspaceChannel(ownerId), requestUntil(request, expiresAt.getTime()), support ? () => verifyAdminToken(request) : undefined);
  });
}
