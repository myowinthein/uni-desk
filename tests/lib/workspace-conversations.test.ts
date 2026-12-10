import { beforeEach, expect, it, vi } from 'vitest';
import { changeWorkspaceMode, saveWorkspaceAnswer, saveWorkspaceTurn } from '@/lib/workspace/conversations';

const { query, budget } = vi.hoisted(() => ({ query: vi.fn(), budget: vi.fn() }));
vi.mock('@/lib/workspace/db', () => ({ workspaceTransaction: (work: (client: { query: typeof query }) => unknown) => work({ query }) }));
vi.mock('@/lib/workspace/analytics-schema', () => ({ workspaceAnalyticsSchema: async () => ({ available: true }) }));
vi.mock('@/lib/workspace/ai-budget', () => ({ checkWorkspaceAiBudget: budget }));

const owner = 'workspace-fixture';
const id = 'chat-fixture';
const chat = { id, title: 'Admissions', mode: 'ai', revision: 2, recordsRequestTime: true };

beforeEach(() => {
  vi.resetAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

it.each([
  ['ai', 'request', 'requested'],
  ['requested', 'join', 'human'],
  ['human', 'leave', 'ai'],
  ['ai', 'end', 'ended'],
] as const)('moves a chat from %s through %s to %s only once', async (mode, action, next) => {
  const changed = { ...chat, mode: next, revision: 3 };
  query.mockResolvedValueOnce({ rows: [{ ...chat, mode }] }).mockResolvedValueOnce({ rows: [changed] });

  expect(await changeWorkspaceMode(owner, id, action)).toMatchObject({ mode: next, revision: 3 });
  expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('revision = revision + 1'), [owner, id, next]);
  const activityCalls = query.mock.calls.filter(([sql]) => sql.includes("'handoff'"));
  expect(activityCalls).toHaveLength(next === 'human' ? 1 : 0);

  query.mockClear().mockResolvedValueOnce({ rows: [changed] });
  expect(await changeWorkspaceMode(owner, id, action)).toMatchObject({ mode: next, revision: 3 });
  expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('FOR UPDATE'), [owner, id]);
});

it.each(['requested', 'human'])('saves a student turn during %s without using the AI budget', async mode => {
  query.mockResolvedValueOnce({ rows: [{ ...chat, mode }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 })
    .mockResolvedValueOnce({ rows: [{ total: 0 }] });

  expect(await saveWorkspaceTurn(owner, id, 'student-turn', 'guest', 'Can you help?')).toEqual({ type: 'saved' });
  expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO workspace_message'), [
    expect.any(String), owner, id, 'student-turn', 'guest', 'Can you help?', '[]',
  ]);
  expect(budget).not.toHaveBeenCalled();
});

it.each([['requested', 'admin'], ['ended', 'guest']] as const)('rejects a new %s turn from %s before writing', async (mode, role) => {
  query.mockResolvedValueOnce({ rows: [{ ...chat, mode }] });

  await expect(saveWorkspaceTurn(owner, id, 'new-turn', role, 'Question')).rejects.toMatchObject({ status: 409 });
  expect(query).toHaveBeenCalledTimes(2);
  expect(budget).not.toHaveBeenCalled();
});

it('saves a staff reply once the chat is in human mode', async () => {
  query.mockResolvedValueOnce({ rows: [{ ...chat, mode: 'human' }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 })
    .mockResolvedValueOnce({ rows: [{ total: 0 }] });

  expect(await saveWorkspaceTurn(owner, id, 'staff-turn', 'admin', 'I can help.')).toEqual({ type: 'saved' });
  expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO workspace_message'), [
    expect.any(String), owner, id, 'staff-turn', 'admin', 'I can help.', '[]',
  ]);
  expect(budget).not.toHaveBeenCalled();
});

it.each([{ mode: 'human', revision: 2 }, { mode: 'ended', revision: 2 }, { mode: 'ai', revision: 3 }])(
  'drops an in-flight answer when the current chat is $mode at revision $revision', async state => {
    query.mockResolvedValueOnce({ rows: [{ ...chat, ...state }] });

    expect(await saveWorkspaceAnswer(owner, id, 2, 'Answer', [], 'local')).toBe(false);
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('FOR UPDATE'), [owner, id]);
  },
);

it('does not touch the chat when the active-workspace insert finds it expired', async () => {
  query.mockResolvedValueOnce({ rows: [chat] });

  expect(await saveWorkspaceAnswer(owner, id, 2, 'Answer', [], 'local')).toBe(false);
  expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('expires_at >'), [
    owner, id, expect.any(String), 'Answer', '[]', 'local',
  ]);
  expect(query).toHaveBeenCalledTimes(2);
});
