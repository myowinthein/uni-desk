import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workspaceTransaction } from '@/lib/workspace/db';

const connect = vi.hoisted(() => vi.fn());
vi.mock('pg', () => ({ Pool: class {
  connect = connect;
  on = vi.fn();
} }));

const success = { rows: [], rowCount: 1 };
const write = 'UPDATE fixture SET ready = true';

function failure(code: string) {
  return Object.assign(new Error('Synthetic PostgreSQL failure'), { code });
}

function client() {
  return { query: vi.fn().mockResolvedValue(success), release: vi.fn() };
}

beforeEach(() => {
  connect.mockReset();
  vi.stubEnv('WORKSPACE_DATABASE_URL', 'postgresql://fixture@localhost/fixture');
});
afterEach(() => vi.unstubAllEnvs());

it('reports an uncertain commit and discards the connection without repeating the write', async () => {
  const connection = client();
  connection.query.mockImplementation(async sql => {
    if (sql === 'COMMIT') throw failure('ECONNRESET');
    return success;
  });
  connect.mockResolvedValue(connection);

  await expect(workspaceTransaction(db => db.query(write), { retryRollback: true }))
    .rejects.toMatchObject({ issue: 'unconfirmed', code: 'ECONNRESET' });

  expect(connection.query.mock.calls).toEqual([['BEGIN'], [write], ['COMMIT'], ['ROLLBACK']]);
  expect(connection.release).toHaveBeenCalledExactlyOnceWith(true);
  expect(connect).toHaveBeenCalledOnce();
});

it('rolls back an opted-in conflict and attempts the same work once on another connection', async () => {
  const first = client();
  const second = client();
  first.query.mockResolvedValueOnce(success).mockRejectedValueOnce(failure('40001'));
  connect.mockResolvedValueOnce(first).mockResolvedValueOnce(second);

  await expect(workspaceTransaction(db => db.query(write), { retryRollback: true })).resolves.toEqual(success);

  expect(first.query.mock.calls).toEqual([['BEGIN'], [write], ['ROLLBACK']]);
  expect(second.query.mock.calls).toEqual([['BEGIN'], [write], ['COMMIT']]);
  expect(first.release).toHaveBeenCalledBefore(second.query);
  expect(second.release).toHaveBeenCalledOnce();
  expect(connect).toHaveBeenCalledTimes(2);
});

it.each([{ retryRollback: false, attempts: 1 }, { retryRollback: true, attempts: 2 }])(
  'stops after $attempts attempt(s) on persistent conflicts', async ({ retryRollback, attempts }) => {
    const connection = client();
    connection.query.mockImplementation(async sql => {
      if (sql === write) throw failure('40P01');
      return success;
    });
    connect.mockResolvedValue(connection);

    await expect(workspaceTransaction(db => db.query(write), { retryRollback })).rejects.toMatchObject({ issue: 'conflict' });
    expect(connect).toHaveBeenCalledTimes(attempts);
    expect(connection.query.mock.calls.filter(([sql]) => sql === 'ROLLBACK')).toHaveLength(attempts);
    expect(connection.query).not.toHaveBeenCalledWith('COMMIT');
  },
);
