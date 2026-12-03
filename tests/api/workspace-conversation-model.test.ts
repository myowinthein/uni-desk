import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { MODELS } from '@/app/chat/constants';
import { GET, POST } from '@/app/api/workspace/conversations/[id]/route';

const { getThread, setModel, saveTurn, reserveRetry, saveAnswer, generateAnswer, generateTitle, updateTitle, summarize, publish, waitUntil } = vi.hoisted(() => ({
  getThread: vi.fn(), setModel: vi.fn(), saveTurn: vi.fn(), reserveRetry: vi.fn(), saveAnswer: vi.fn(), generateAnswer: vi.fn(),
  generateTitle: vi.fn(), updateTitle: vi.fn(), summarize: vi.fn(), publish: vi.fn(), waitUntil: vi.fn(),
}));

vi.mock('@vercel/functions', () => ({ waitUntil }));
vi.mock('@/lib/workspace/temporary', () => ({
  temporarySession: async () => ({ id: 'test-workspace', email: '', expiresAt: new Date() }),
}));
vi.mock('@/lib/workspace/conversations', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/workspace/conversations')>(),
  getWorkspaceThread: getThread, setWorkspaceConversationModel: setModel,
  saveWorkspaceTurn: saveTurn, reserveWorkspaceReplyRetry: reserveRetry, saveWorkspaceAnswer: saveAnswer,
  saveWorkspaceSummary: vi.fn(), updateWorkspaceConversationTitle: updateTitle,
}));
vi.mock('@/lib/workspace/answer', () => ({ generateWorkspaceAnswer: generateAnswer, generateWorkspaceChatTitle: generateTitle, summarizeWorkspace: summarize }));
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
  getThread.mockResolvedValue({ conversation: { id, title: 'Program options', mode: 'ai', revision: 1, geminiModel: MODELS[1] }, messages });
  saveTurn.mockResolvedValue({ type: 'generate', revision: 1 });
  saveAnswer.mockResolvedValue(true);
  generateAnswer.mockResolvedValue({ text: 'Computer science.', sources: [] });
  summarize.mockResolvedValue('The student asked about available programs.');
});

it('retries a saved question and renames its provisional title without blocking the reply', async () => {
  const messageId = '8a08cff7-12fa-4806-9c56-adcd2fcec9fe';
  const question = 'Compare graduation rates at the University of Florida and Florida State University.';
  const title = 'Compare graduation rates at the University of Florida and Florida State …';
  const turns = [{ role: 'guest', text: 'Hi' }, { id: messageId, role: 'guest', text: question }];
  const pendingTitle = Promise.withResolvers<string>();
  generateTitle.mockReturnValueOnce(pendingTitle.promise);
  updateTitle.mockResolvedValueOnce(true);
  reserveRetry.mockResolvedValue({ type: 'generate', revision: 2, text: question });
  getThread.mockResolvedValue({ conversation: { id, title, mode: 'ai', revision: 2, geminiModel: MODELS[1] }, messages: turns });

  const response = await post({ action: 'retry-reply', messageId, revision: 1, text: 'A different question' });

  expect(response.status).toBe(200);
  expect(reserveRetry).toHaveBeenCalledWith(workspaceId, id, messageId, 1);
  expect(generateAnswer).toHaveBeenCalledWith(workspaceId, question, turns, MODELS[1]);
  expect(saveAnswer).toHaveBeenCalledWith(workspaceId, id, 2, 'Computer science.', []);
  expect(saveTurn).not.toHaveBeenCalled();
  expect(generateTitle).toHaveBeenCalledWith(workspaceId, question, title, MODELS[1]);
  expect(updateTitle).not.toHaveBeenCalled();

  pendingTitle.resolve('Florida university graduation rates');
  await waitUntil.mock.calls[0][0];
  expect(updateTitle).toHaveBeenCalledWith(workspaceId, id, title, 'Florida university graduation rates');
  expect(publish.mock.calls).toEqual([[workspaceId], [workspaceId]]);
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
  expect(generateAnswer).toHaveBeenCalledWith(workspaceId, 'What can I study?', messages, MODELS[1]);
  expect(generateTitle).not.toHaveBeenCalled();

  expect((await post({ action: 'summarize' })).status).toBe(200);
  expect((await GET(new NextRequest(`${url}?summary=1`), params)).status).toBe(200);
  expect(summarize.mock.calls).toEqual([
    [workspaceId, messages, MODELS[1]],
    [workspaceId, messages, MODELS[1]],
  ]);
});
