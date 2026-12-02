import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { MODELS } from '@/app/chat/constants';
import { GET, POST } from '@/app/api/workspace/conversations/[id]/route';

const { getThread, setModel, saveTurn, generateAnswer, summarize, publish } = vi.hoisted(() => ({
  getThread: vi.fn(), setModel: vi.fn(), saveTurn: vi.fn(), generateAnswer: vi.fn(),
  summarize: vi.fn(), publish: vi.fn(),
}));

vi.mock('@/lib/workspace/temporary', () => ({
  temporarySession: async () => ({ id: 'test-workspace', email: '', expiresAt: new Date() }),
}));
vi.mock('@/lib/workspace/conversations', () => ({
  getWorkspaceThread: getThread, setWorkspaceConversationModel: setModel,
  saveWorkspaceTurn: saveTurn, saveWorkspaceAnswer: vi.fn().mockResolvedValue(true),
  saveWorkspaceSummary: vi.fn(),
}));
vi.mock('@/lib/workspace/answer', () => ({ generateWorkspaceAnswer: generateAnswer, summarizeWorkspace: summarize }));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: publish }));
vi.mock('@/lib/guest-ai-budget', () => ({ checkGuestAiBudget: async () => null }));

const id = '550e8400-e29b-41d4-a716-446655440000';
const params = { params: { id } };
const url = `http://localhost/api/workspace/conversations/${id}`;
const workspaceId = 'test-workspace';
const messages = [{ id: 'first-message', role: 'guest', text: 'What can I study?' }];

function post(body: unknown) {
  return POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params);
}

beforeEach(() => {
  vi.clearAllMocks();
  getThread.mockResolvedValue({ conversation: { id, geminiModel: MODELS[1] }, messages });
  saveTurn.mockResolvedValue({ type: 'generate', revision: 1 });
  generateAnswer.mockResolvedValue({ text: 'Computer science.', sources: [] });
  summarize.mockResolvedValue('The student asked about available programs.');
});

it('rejects unsupported models and permits a deliberate reset to the workspace default', async () => {
  expect((await post({ action: 'model', model: 'unavailable-model' })).status).toBe(400);
  expect(setModel).not.toHaveBeenCalled();

  getThread.mockResolvedValueOnce({ conversation: { id, geminiModel: null }, messages });
  const response = await post({ action: 'model', model: null });
  expect(response.status).toBe(200);
  expect((await response.json()).conversation.geminiModel).toBeNull();
  expect(setModel).toHaveBeenCalledWith(workspaceId, id, null);
});

it('uses the stored conversation model for replies and both summary actions without a client override', async () => {
  const answer = await post({ action: 'message', role: 'guest', requestId: id, text: 'What can I study?' });
  expect(answer.status).toBe(200);
  expect(generateAnswer).toHaveBeenCalledWith(workspaceId, 'What can I study?', messages, MODELS[1], false);

  expect((await post({ action: 'summarize' })).status).toBe(200);
  expect((await GET(new NextRequest(`${url}?summary=1`), params)).status).toBe(200);
  expect(summarize.mock.calls).toEqual([
    [workspaceId, messages, MODELS[1]],
    [workspaceId, messages, MODELS[1]],
  ]);
});
