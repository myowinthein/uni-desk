import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { MODELS } from '@/app/chat/constants';
import { GET, POST } from '@/app/api/workspace/conversations/[id]/route';

const { getThread, setModel, saveTurn, reserveRetry, saveAnswer, generateAnswer, summarize, publish } = vi.hoisted(() => ({
  getThread: vi.fn(), setModel: vi.fn(), saveTurn: vi.fn(), reserveRetry: vi.fn(), saveAnswer: vi.fn(), generateAnswer: vi.fn(),
  summarize: vi.fn(), publish: vi.fn(),
}));

vi.mock('@/lib/workspace/temporary', () => ({
  temporarySession: async () => ({ id: 'test-workspace', email: '', expiresAt: new Date() }),
}));
vi.mock('@/lib/workspace/conversations', () => ({
  getWorkspaceThread: getThread, setWorkspaceConversationModel: setModel,
  saveWorkspaceTurn: saveTurn, reserveWorkspaceReplyRetry: reserveRetry, saveWorkspaceAnswer: saveAnswer,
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
  getThread.mockResolvedValue({ conversation: { id, mode: 'ai', revision: 1, geminiModel: MODELS[1] }, messages });
  saveTurn.mockResolvedValue({ type: 'generate', revision: 1 });
  saveAnswer.mockResolvedValue(true);
  generateAnswer.mockResolvedValue({ text: 'Computer science.', sources: [] });
  summarize.mockResolvedValue('The student asked about available programs.');
});

it('retries an unanswered question from storage without saving another student message', async () => {
  const messageId = '8a08cff7-12fa-4806-9c56-adcd2fcec9fe';
  reserveRetry.mockResolvedValue({ type: 'generate', revision: 2, text: messages[0].text });
  getThread.mockResolvedValue({ conversation: { id, mode: 'ai', revision: 2, geminiModel: MODELS[1] }, messages });

  const response = await post({ action: 'retry-reply', messageId, revision: 1, text: 'A different question' });

  expect(response.status).toBe(200);
  expect(reserveRetry).toHaveBeenCalledWith(workspaceId, id, messageId, 1);
  expect(generateAnswer).toHaveBeenCalledWith(workspaceId, messages[0].text, messages, MODELS[1], false);
  expect(saveAnswer).toHaveBeenCalledWith(workspaceId, id, 2, 'Computer science.', [], undefined);
  expect(saveTurn).not.toHaveBeenCalled();
});

it('returns the latest thread without calling Gemini when another reply already won the retry', async () => {
  reserveRetry.mockResolvedValue({ type: 'changed' });
  const latest = { conversation: { id, mode: 'ai', revision: 2 }, messages: [...messages, { role: 'ai', text: 'An answer.' }] };
  getThread.mockResolvedValue(latest);
  const response = await post({ action: 'retry-reply', messageId: id, revision: 1 });

  expect(await response.json()).toEqual(latest);
  expect(generateAnswer).not.toHaveBeenCalled();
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
