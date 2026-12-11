import type { NextRequest } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { createWorkspaceConversation } from '@/lib/workspace/conversations';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { readWorkspaceStudentId } from '@/lib/workspace/students';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    const studentId = body?.studentId === undefined ? undefined : readWorkspaceStudentId(body.studentId);
    const conversation = await createWorkspaceConversation(ownerId, studentId);
    waitUntil(publishWorkspace(ownerId, { kind: 'conversation', conversation, origin: workspaceEventOrigin(request) }));
    return workspaceJson({ id: conversation.id, conversation }, 201);
  });
}
