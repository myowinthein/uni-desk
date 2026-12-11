import { beforeEach, expect, it, vi } from 'vitest';
import { saveWorkspaceTurn, reserveWorkspaceReplyRetry } from '@/lib/workspace/conversations';
import { RedisServiceError } from '@/lib/redis-error';

const { query, budget } = vi.hoisted(() => ({ query: vi.fn(), budget: vi.fn() }));
vi.mock('@/lib/workspace/db', () => ({ workspaceTransaction: (run: (client: object) => unknown) => run({ query }) }));
vi.mock('@/lib/workspace/ai-budget', () => ({ checkWorkspaceAiBudget: budget }));

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

it('saves the guest message and a reservation reference while the AI budget is unavailable', async () => {
  query.mockResolvedValueOnce({ rows: [{ mode: 'ai', revision: 0, title: 'Admissions' }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [{ total: 0 }] });
  budget.mockRejectedValueOnce(new RedisServiceError('temporary', true));

  expect(await saveWorkspaceTurn('workspace', 'chat', 'request', 'guest', 'When can I apply?')).toEqual({ type: 'deferred' });
  expect(budget).toHaveBeenCalledWith('workspace', 'chat:send:request');
  const saved = query.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO workspace_message'))?.[1];
  expect(saved?.slice(1, 6)).toEqual(['workspace', 'chat', 'request', 'guest', 'When can I apply?']);
  expect(JSON.parse(saved?.[6])).toEqual({
    budgetReservation: 'chat:send:request', replyRevision: 1, replyError: expect.stringContaining('Your question was saved'),
  });
});

it('reuses the original credit reservation when retrying a deferred answer', async () => {
  query.mockResolvedValueOnce({ rows: [{ mode: 'ai', revision: 1 }] }).mockResolvedValueOnce({ rows: [{
    id: 'message', role: 'guest', body: 'When can I apply?', budgetReservation: 'chat:send:request',
    replyError: 'AI is temporarily unavailable.',
  }] });
  budget.mockResolvedValueOnce(null);

  expect(await reserveWorkspaceReplyRetry('workspace', 'chat', 'message', 1))
    .toEqual({ type: 'generate', revision: 2, text: 'When can I apply?' });
  expect(budget).toHaveBeenCalledWith('workspace', 'chat:send:request');
});

it.each([
  ['saved for staff', {}],
  ['cancelled by the handoff', { replyRevision: 1, replyPendingUntil: '2000-01-01T00:00:00Z' }],
  ['still running', { replyRevision: 3, replyPendingUntil: '2099-01-01T00:00:00Z' }],
] as const)('uses no AI budget when the latest message is %s', async (_label, attempt) => {
  query.mockResolvedValueOnce({ rows: [{ mode: 'ai', revision: 3 }] }).mockResolvedValueOnce({ rows: [{
    id: 'message', role: 'guest', body: 'When can I apply?', ...attempt,
  }] });

  expect(await reserveWorkspaceReplyRetry('workspace', 'chat', 'message', 3)).toEqual({ type: 'changed' });
  expect(budget).not.toHaveBeenCalled();
});

it('saves and reserves the original request once across identical retries', async () => {
  const text = 'When can I apply?';
  const conversation = { mode: 'ai', revision: 0, title: 'Admissions' };
  query.mockResolvedValueOnce({ rows: [conversation] })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 })
    .mockResolvedValueOnce({ rows: [{ total: 0 }] });
  budget.mockResolvedValue(null);

  expect(await saveWorkspaceTurn('workspace', 'chat', 'request', 'guest', text))
    .toEqual({ type: 'generate', revision: 1 });
  const insert = query.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO workspace_message'));
  expect(insert?.[1].slice(1, 6)).toEqual(['workspace', 'chat', 'request', 'guest', text]);

  query.mockResolvedValueOnce({ rows: [{ ...conversation, revision: 1 }] })
    .mockResolvedValueOnce({ rows: [{ role: 'guest', body: text }], rowCount: 1 })
    .mockResolvedValueOnce({ rows: [{ ...conversation, revision: 1 }] })
    .mockResolvedValueOnce({ rows: [{ role: 'guest', body: text }], rowCount: 1 });

  expect(await saveWorkspaceTurn('workspace', 'chat', 'request', 'guest', text)).toEqual({ type: 'saved' });
  await expect(saveWorkspaceTurn('workspace', 'chat', 'request', 'guest', 'Different text'))
    .rejects.toMatchObject({ status: 409 });
  expect(budget).toHaveBeenCalledExactlyOnceWith('workspace', 'chat:send:request');
  expect(query.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO workspace_message'))).toHaveLength(1);
});
