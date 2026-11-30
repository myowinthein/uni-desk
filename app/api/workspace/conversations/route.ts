import type { NextRequest } from 'next/server';
import { createWorkspaceConversation } from '@/lib/workspace/conversations';
import { copyLatestGuestChat } from '@/lib/workspace/data';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { publishWorkspace } from '@/lib/workspace/events';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    const id = body?.fromGuest === true
      ? await copyLatestGuestChat(request, ownerId)
      : (await createWorkspaceConversation(ownerId)).id;
    await publishWorkspace(ownerId);
    return workspaceJson({ id }, 201);
  });
}
