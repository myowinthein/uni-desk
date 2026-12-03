import type { NextRequest } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { createWorkspaceConversation } from '@/lib/workspace/conversations';
import { copyLatestGuestChat } from '@/lib/workspace/data';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { readWorkspaceStudentId } from '@/lib/workspace/students';
import { publishWorkspace } from '@/lib/workspace/events';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    const studentId = readWorkspaceStudentId(body?.studentId);
    if (body?.fromGuest === true) {
      const result = await copyLatestGuestChat(request, ownerId, studentId);
      await publishWorkspace(ownerId);
      return workspaceJson(result, 201);
    }
    const conversation = await createWorkspaceConversation(ownerId, studentId);
    waitUntil(publishWorkspace(ownerId));
    return workspaceJson({ id: conversation.id, conversation }, 201);
  });
}
