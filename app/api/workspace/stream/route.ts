import type { NextRequest } from 'next/server';
import { createChannelSSE } from '@/lib/sse';
import { workspaceChannel } from '@/lib/workspace/events';
import { withWorkspace } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => createChannelSSE(workspaceChannel(ownerId), request));
}
