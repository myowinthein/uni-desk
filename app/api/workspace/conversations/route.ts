import type { NextRequest } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { createWorkspaceConversation } from '@/lib/workspace/conversations';
import { withWorkspace, workspaceBody, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { readWorkspaceStudentId } from '@/lib/workspace/students';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    if (body?.fromGuest === true) {
      throw new WorkspaceError('Guest chats can no longer be copied to a workspace.', 400);
    }
    const studentId = readWorkspaceStudentId(body?.studentId);
    const conversation = await createWorkspaceConversation(ownerId, studentId);
    waitUntil(publishWorkspace(ownerId, { kind: 'conversation', conversation, origin: workspaceEventOrigin(request) }));
    return workspaceJson({ id: conversation.id, conversation }, 201);
  });
}
