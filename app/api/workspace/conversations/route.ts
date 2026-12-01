import type { NextRequest } from 'next/server';
import { createWorkspaceConversation } from '@/lib/workspace/conversations';
import { copyLatestGuestChat } from '@/lib/workspace/data';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { publishWorkspace } from '@/lib/workspace/events';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    if (body?.fromGuest === true) {
      const result = await copyLatestGuestChat(request, ownerId);
      await publishWorkspace(ownerId);
      return workspaceJson(result, 201);
    }
    const conversation = await createWorkspaceConversation(ownerId);
    await publishWorkspace(ownerId);
    return workspaceJson({ id: conversation.id, conversation }, 201);
  });
}
