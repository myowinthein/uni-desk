import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { initialGeminiModels } from '@/lib/gemini-model-defaults.mjs';
import { WORKSPACE_PENDING_CHAT_TITLE } from '@/lib/chat-title';
import { GET, POST } from '@/app/api/workspace/conversations/[id]/route';
import { processWorkspaceTitle, workspaceTitleRetryDelay } from '@/lib/workspace/title-queue';
import { WorkspaceError } from '@/lib/workspace/error';

const { getThread, setModel, saveTurn, reserveRetry, saveAnswer, generateAnswer, generateTitle, updateTitle, summarize, publish, waitUntil, send } = vi.hoisted(() => ({
  getThread: vi.fn(), setModel: vi.fn(), saveTurn: vi.fn(), reserveRetry: vi.fn(), saveAnswer: vi.fn(), generateAnswer: vi.fn(),
  generateTitle: vi.fn(), updateTitle: vi.fn(), summarize: vi.fn(), publish: vi.fn(), waitUntil: vi.fn(), send: vi.fn(),
}));
const { failReply, query } = vi.hoisted(() => ({ failReply: vi.fn(), query: vi.fn() }));

vi.mock('@vercel/functions', () => ({ waitUntil }));
vi.mock('@vercel/queue', () => ({ send }));
vi.mock('@/lib/workspace/db', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/db')>(), workspacePool: () => ({ query }),
}));
vi.mock('@/lib/workspace/temporary', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/workspace/temporary')>(),
  temporarySession: async () => ({ id: 'test-workspace', email: '', expiresAt: new Date() }),
}));
vi.mock('@/lib/workspace/conversations', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/workspace/conversations')>(),
  getWorkspaceThread: getThread, setWorkspaceConversationModel: setModel,
  saveWorkspaceTurn: saveTurn, reserveWorkspaceReplyRetry: reserveRetry, saveWorkspaceAnswer: saveAnswer,
  saveWorkspaceSummary: vi.fn(), updateWorkspaceConversationTitle: updateTitle, failWorkspaceReply: failReply,
}));
vi.mock('@/lib/workspace/answer', () => ({ generateWorkspaceAnswer: generateAnswer, generateWorkspaceChatTitle: generateTitle, summarizeWorkspace: summarize }));
vi.mock('@/lib/gemini-settings', () => ({ readGeminiSettings: async () => ({ models: initialGeminiModels }) }));
vi.mock('@/lib/workspace/events', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/events')>(), publishWorkspace: publish,
}));
vi.mock('@/lib/workspace/ai-budget', () => ({ checkWorkspaceAiBudget: async () => null }));

const id = '550e8400-e29b-41d4-a716-446655440000';
const params = { params: { id } };
const url = `http://localhost/api/workspace/conversations/${id}`;
const workspaceId = 'test-workspace';
const titleJob = { ownerId: workspaceId, conversationId: id };
const question = 'Compare graduation rates at the University of Florida and Florida State University.';
const compactTitle = 'UF and FSU graduation rates';
const messages = [{ id: 'first-message', role: 'guest', text: 'What can I study?' }];
const MODELS = initialGeminiModels.map(({ id }) => id);

function post(body: unknown) {
  return POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params);
}

beforeEach(() => {
  vi.clearAllMocks();
  getThread.mockResolvedValue({ conversation: { id, title: 'Program options', mode: 'ai', revision: 1, geminiModel: MODELS[1] }, messages });
  saveTurn.mockResolvedValue({ type: 'generate', revision: 1 });
  saveAnswer.mockResolvedValue(true);
  failReply.mockResolvedValue(true);
  query.mockResolvedValue({ rows: [] });
  generateAnswer.mockResolvedValue({ text: 'Computer science.', sources: [], replyModel: MODELS[0] });
  summarize.mockResolvedValue('The student asked about available programs.');
});

it('retries a saved question and queues a rename for its legacy title', async () => {
  const messageId = '8a08cff7-12fa-4806-9c56-adcd2fcec9fe';
  const title = 'Compare graduation rates at the University of Florida and Florida State …';
  const turns = [{ role: 'guest', text: 'Hi' }, { id: messageId, role: 'guest', text: question }];
  reserveRetry.mockResolvedValue({ type: 'generate', revision: 2, text: question });
  getThread.mockResolvedValue({ conversation: { id, title, mode: 'ai', revision: 2, geminiModel: MODELS[1] }, messages: turns });

  const response = await post({ action: 'retry-reply', messageId, revision: 1, text: 'A different question' });

  expect(response.status).toBe(200);
  expect(reserveRetry).toHaveBeenCalledWith(workspaceId, id, messageId, 1);
  expect(generateAnswer).toHaveBeenCalledWith(workspaceId, question, turns, MODELS[1]);
  expect(saveAnswer).toHaveBeenCalledWith(workspaceId, id, 2, 'Computer science.', [], MODELS[0]);
  expect(saveTurn).not.toHaveBeenCalled();
  await waitUntil.mock.calls[0][0];
  expect(send).toHaveBeenCalledWith('workspace-conversation-title', titleJob, expect.objectContaining({ idempotencyKey: id }));
});

it('queues the first university question in staff mode and skips a chat containing only a greeting', async () => {
  const conversation = { id, title: WORKSPACE_PENDING_CHAT_TITLE, mode: 'human', revision: 1 };
  const greeting = { role: 'guest', text: 'Hi' };
  saveTurn.mockResolvedValue({ type: 'saved' });
  getThread.mockResolvedValueOnce({ conversation, messages: [greeting] });
  expect((await post({ action: 'message', role: 'guest', requestId: id, text: greeting.text })).status).toBe(200);
  await waitUntil.mock.calls[0][0];
  expect(send).not.toHaveBeenCalled();

  getThread.mockResolvedValue({ conversation, messages: [greeting, { role: 'guest', text: question }] });
  expect((await post({ action: 'message', role: 'guest', requestId: id, text: question })).status).toBe(200);
  await waitUntil.mock.calls[1][0];
  expect(send).toHaveBeenCalledWith('workspace-conversation-title', titleJob, expect.objectContaining({ idempotencyKey: id }));
  expect(generateAnswer).not.toHaveBeenCalled();
});

it.each([WORKSPACE_PENDING_CHAT_TITLE, 'Student conversation'])('retries the %s title and skips completed or expired chats', async titleFallback => {
  const conversation = { id, title: titleFallback, geminiModel: MODELS[1] };
  const turns = [{ role: 'guest', text: question }, { role: 'ai', text: 'An answer.' }];
  getThread.mockResolvedValue({ conversation, messages: turns });
  generateTitle.mockResolvedValueOnce(undefined).mockResolvedValueOnce(compactTitle);
  const renamed = { id, title: compactTitle, mode: 'ai', revision: 2, updatedAt: '2026-12-04T00:00:00.000Z' };
  updateTitle.mockResolvedValueOnce(renamed);

  await expect(processWorkspaceTitle(titleJob)).rejects.toThrow('Gemini did not return a usable workspace title.');
  expect(updateTitle).not.toHaveBeenCalled();
  expect([1, 2, 3, 4, 5].map(workspaceTitleRetryDelay)).toEqual([30, 120, 600, 900, 900]);

  await processWorkspaceTitle(titleJob);
  expect(generateTitle).toHaveBeenCalledWith(workspaceId, question, titleFallback, MODELS[1]);
  expect(updateTitle).toHaveBeenCalledWith(workspaceId, id, titleFallback, compactTitle);
  expect(publish).toHaveBeenCalledWith(workspaceId, { kind: 'metadata', conversation: renamed });

  getThread.mockResolvedValueOnce({ conversation: { ...conversation, title: compactTitle }, messages: turns });
  getThread.mockRejectedValueOnce(new WorkspaceError('Chat not found.', 404));
  await processWorkspaceTitle(titleJob);
  await processWorkspaceTitle(titleJob);
  expect(generateTitle).toHaveBeenCalledTimes(2);
  expect(getThread).toHaveBeenLastCalledWith(workspaceId, id, true);
});

it('returns the latest thread without calling Gemini when another reply already won the retry', async () => {
  reserveRetry.mockResolvedValue({ type: 'changed' });
  const latest = { conversation: { id, mode: 'ai', revision: 2 }, messages: [...messages, { role: 'ai', text: 'An answer.' }] };
  getThread.mockResolvedValue(latest);
  const response = await post({ action: 'retry-reply', messageId: id, revision: 1 });

  expect(await response.json()).toEqual(latest);
  expect(generateAnswer).not.toHaveBeenCalled();
});

it.each([false, true])('populates the cache only when the generated reply is saved (%s)', async saved => {
  const populateCache = vi.fn().mockResolvedValue(undefined);
  generateAnswer.mockResolvedValue({ text: 'The placement year is optional.', sources: [], replyModel: MODELS[0], populateCache });
  saveAnswer.mockResolvedValue(saved);

  const response = await post({ action: 'message', role: 'guest', requestId: id, text: question });

  expect(response.status).toBe(200);
  expect(saveAnswer).toHaveBeenCalledOnce();
  expect(populateCache).toHaveBeenCalledTimes(saved ? 1 : 0);
});

it('returns the deferred reply state and still queues a title for the saved question', async () => {
  saveTurn.mockResolvedValueOnce({ type: 'deferred' });
  const saved = { id: 'saved-question', role: 'guest', text: question, replyError: 'AI is temporarily unavailable.' };
  const thread = { conversation: { id, title: WORKSPACE_PENDING_CHAT_TITLE, mode: 'ai', revision: 1 }, messages: [saved] };
  getThread.mockResolvedValue(thread);
  const response = await post({ action: 'message', role: 'guest', requestId: id, text: question, response: 'changes' });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(thread);
  expect(publish).toHaveBeenCalledWith(workspaceId, expect.objectContaining({ kind: 'thread' }));
  expect(generateAnswer).not.toHaveBeenCalled();
  await waitUntil.mock.calls[0][0];
  expect(send).toHaveBeenCalledWith('workspace-conversation-title', titleJob, expect.objectContaining({ idempotencyKey: id }));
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
  await waitUntil.mock.calls[0][0];
  expect(send).not.toHaveBeenCalled();

  expect((await post({ action: 'summarize' })).status).toBe(200);
  expect((await GET(new NextRequest(`${url}?summary=1`), params)).status).toBe(200);
  expect(summarize.mock.calls).toEqual([
    [workspaceId, messages, MODELS[1]],
    [workspaceId, messages, MODELS[1]],
  ]);
});

it('acknowledges the saved student turn before Gemini responds and publishes the later reply', async () => {
  const previous = '8a08cff7-12fa-4806-9c56-adcd2fcec9fe';
  let finish!: (answer: { text: string; sources: []; replyModel: typeof MODELS[number] }) => void;
  generateAnswer.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const change = { conversation: { id, mode: 'ai', revision: 1, messageCount: 2 }, messages, anchor: previous };
  getThread.mockResolvedValueOnce({ conversation: { id, mode: 'ai', revision: 1 }, messages });
  getThread.mockResolvedValueOnce(change);

  const response = await post({ action: 'message', role: 'guest', requestId: id, text: question, response: 'changes', after: previous });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(change);
  expect(getThread).toHaveBeenCalledWith(workspaceId, id, false, previous);
  expect(saveAnswer).not.toHaveBeenCalled();
  finish({ text: 'The answer.', sources: [], replyModel: MODELS[1] });
  await Promise.all(waitUntil.mock.calls.map(([work]) => work));
  expect(saveAnswer).toHaveBeenCalledWith(workspaceId, id, 1, 'The answer.', [], MODELS[1]);
  expect(publish).toHaveBeenCalledWith(workspaceId, { kind: 'thread', id });
});

it('keeps the acknowledged student question and publishes retry feedback when Gemini fails', async () => {
  let fail!: (error: Error) => void;
  generateAnswer.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject; }));
  const savedThread = { conversation: { id, title: 'Admissions', mode: 'ai', revision: 1 }, messages };
  getThread.mockResolvedValue(savedThread);

  const response = await post({ action: 'message', role: 'guest', requestId: id, text: question, response: 'changes' });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(savedThread);
  fail(new Error('Provider unavailable'));
  await Promise.all(waitUntil.mock.calls.map(([work]) => work));

  expect(saveTurn).toHaveBeenCalledExactlyOnceWith(workspaceId, id, id, 'guest', question);
  expect(saveAnswer).not.toHaveBeenCalled();
  expect(failReply).toHaveBeenCalledExactlyOnceWith(workspaceId, id, 1, expect.stringContaining('Retry the answer'));
  expect(publish).toHaveBeenLastCalledWith(workspaceId, { kind: 'thread', id });
});
