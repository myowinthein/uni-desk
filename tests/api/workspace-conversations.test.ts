import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/workspace/conversations/route';
import { UNTITLED_CHAT } from '@/lib/chat-title';

const { createConversation, publish } = vi.hoisted(() => ({ createConversation: vi.fn(), publish: vi.fn() }));
const workspaceId = 'test-workspace';
const studentId = '550e8400-e29b-41d4-a716-446655440000';

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
vi.mock('@/lib/workspace/temporary', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/workspace/temporary')>(),
  temporarySession: async () => ({ id: workspaceId, email: '', expiresAt: new Date() }),
}));
vi.mock('@/lib/workspace/conversations', () => ({ createWorkspaceConversation: createConversation }));
vi.mock('@/lib/workspace/events', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/events')>(), publishWorkspace: publish,
}));

function post(body: unknown) {
  return POST(new NextRequest('http://localhost/api/workspace/conversations', {
    method: 'POST', body: JSON.stringify(body),
  }));
}

beforeEach(() => { vi.clearAllMocks(); });

it('rejects a guest copy request from an older tab without creating a conversation', async () => {
  const response = await post({ fromGuest: true, studentId });

  expect(response.status).toBe(400);
  expect(createConversation).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it('still opens an empty conversation for the selected workspace student', async () => {
  const conversation = { id: 'new-conversation', studentId, title: UNTITLED_CHAT, mode: 'ai', messageCount: 0 };
  createConversation.mockResolvedValueOnce(conversation);

  const response = await post({ studentId });

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ id: conversation.id, conversation });
  expect(createConversation).toHaveBeenCalledWith(workspaceId, studentId);
  expect(publish).toHaveBeenCalledWith(workspaceId, { kind: 'conversation', conversation });
});
