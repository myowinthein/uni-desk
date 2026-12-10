import { beforeEach, expect, it, vi } from 'vitest';
import { processWorkspaceVectorJob } from '@/lib/workspace/vector-jobs';
import { VectorServiceError } from '@/lib/workspace/vector-index.mjs';

const storage = vi.hoisted(() => ({ query: vi.fn(), indexRows: vi.fn(), namespace: vi.fn(), deleteRows: vi.fn() }));
vi.mock('@/lib/workspace/db', () => ({
  workspaceTransaction: (run: (client: { query: typeof storage.query }) => unknown) => run({ query: storage.query }),
}));
vi.mock('@/lib/workspace/sources', () => ({ indexCurrentWorkspaceRows: storage.indexRows }));
vi.mock('@/lib/workspace/vector-index.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/vector-index.mjs')>(),
  workspaceVectorIndex: () => ({ namespace: storage.namespace }),
}));

const id = '33a98327-8c88-43bb-8d06-8c0669868d07';
const job = { workspaceId: 'workspace', sourceId: 'source', rowIds: ['row'], kind: 'index', attempts: 0, retryIn: 0 };

function pendingJob(kind = job.kind) {
  storage.query.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rows: [{ ...job, kind }] });
}

beforeEach(() => {
  vi.resetAllMocks();
  storage.query.mockResolvedValue({ rowCount: 1, rows: [] });
  storage.namespace.mockReturnValue({ delete: storage.deleteRows });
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

it('skips all Vector writes when the job belongs to an expired workspace', async () => {
  storage.query.mockResolvedValueOnce({ rowCount: 0 });

  await processWorkspaceVectorJob({ id });

  expect(storage.query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('t.expires_at > clock_timestamp()'), [id]);
  expect(storage.namespace).not.toHaveBeenCalled();
  expect(storage.indexRows).not.toHaveBeenCalled();
});

it('retires only the named rows in the workspace namespace even if the namespace is already gone', async () => {
  pendingJob('retire');
  storage.deleteRows.mockRejectedValueOnce(new VectorServiceError('missing', 404));

  await processWorkspaceVectorJob({ id });

  expect(storage.namespace).toHaveBeenCalledExactlyOnceWith('workspace-workspace');
  expect(storage.deleteRows).toHaveBeenCalledExactlyOnceWith(job.rowIds);
  expect(storage.query).toHaveBeenLastCalledWith('DELETE FROM workspace_vector_job WHERE id = $1', [id]);
});

it('retains a failed removal for retry and filters by the removed source only', async () => {
  pendingJob('remove');
  storage.deleteRows.mockRejectedValueOnce(new VectorServiceError('temporary', 503));

  await expect(processWorkspaceVectorJob({ id })).rejects.toMatchObject({ seconds: 30 });
  expect(storage.namespace).toHaveBeenCalledExactlyOnceWith('workspace-workspace');
  expect(storage.deleteRows).toHaveBeenCalledExactlyOnceWith({ filter: "sourceId = 'source'" });
  expect(storage.query).toHaveBeenLastCalledWith(expect.stringContaining('next_attempt_at'), [id, 30, null]);
  expect(storage.query).not.toHaveBeenCalledWith(expect.stringContaining('DELETE FROM workspace_vector_job'), [id]);
});
