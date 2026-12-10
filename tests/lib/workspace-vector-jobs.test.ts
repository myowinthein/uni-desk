import { beforeEach, expect, it, vi } from 'vitest';
import { processWorkspaceVectorJob } from '@/lib/workspace/vector-jobs';
import { VectorServiceError } from '@/lib/workspace/vector-index.mjs';

const storage = vi.hoisted(() => ({ query: vi.fn(), indexRows: vi.fn() }));
vi.mock('@/lib/workspace/db', () => ({
  workspaceTransaction: (run: (client: { query: typeof storage.query }) => unknown) => run({ query: storage.query }),
}));
vi.mock('@/lib/workspace/sources', () => ({ indexCurrentWorkspaceRows: storage.indexRows }));

const id = '33a98327-8c88-43bb-8d06-8c0669868d07';
const job = { workspaceId: 'workspace', sourceId: 'source', rowIds: ['row'], kind: 'index', attempts: 0, retryIn: 0 };

function pendingJob() {
  storage.query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rows: [job] });
}

beforeEach(() => {
  vi.resetAllMocks();
  storage.query.mockResolvedValue({ rowCount: 1, rows: [] });
});

it('stores the next attempt and uses the same job and row IDs on redelivery', async () => {
  pendingJob();
  storage.indexRows.mockRejectedValueOnce(new VectorServiceError('busy', 429, 45));

  await expect(processWorkspaceVectorJob({ id })).rejects.toMatchObject({ seconds: 45 });
  expect(storage.query).toHaveBeenLastCalledWith(expect.stringContaining('next_attempt_at'), [id, 45, null]);
  expect(storage.query).not.toHaveBeenCalledWith(expect.stringContaining('DELETE FROM workspace_vector_job'), [id]);

  pendingJob();
  await processWorkspaceVectorJob({ id });
  expect(storage.indexRows.mock.calls.map(([, ...rest]) => rest)).toEqual([
    [job.workspaceId, job.sourceId, job.rowIds], [job.workspaceId, job.sourceId, job.rowIds],
  ]);
  expect(storage.query).toHaveBeenLastCalledWith('DELETE FROM workspace_vector_job WHERE id = $1', [id]);
});

it('records an operator issue without resubmitting an invalid Vector write', async () => {
  pendingJob();
  storage.indexRows.mockRejectedValueOnce(new VectorServiceError('configuration', 401));

  await expect(processWorkspaceVectorJob({ id })).resolves.toBeUndefined();
  expect(storage.query).toHaveBeenLastCalledWith(expect.stringContaining('blocked_issue'), [id, 30, 'configuration']);
  expect(storage.indexRows).toHaveBeenCalledOnce();
});
