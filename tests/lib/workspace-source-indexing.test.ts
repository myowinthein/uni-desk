import { expect, it, vi } from 'vitest';
import { indexCurrentWorkspaceRows, indexWorkspaceSource, searchWorkspaceRows, storeWorkspaceSource } from '@/lib/workspace/sources';

const storage = vi.hoisted(() => ({
  query: vi.fn(), read: vi.fn(), match: vi.fn(), upsert: vi.fn(), remove: vi.fn(),
}));

vi.mock('@/lib/workspace/db', () => ({
  workspacePool: () => ({ query: storage.read }),
  workspaceTransaction: async (work: (client: { query: typeof storage.query }) => unknown) => work({ query: storage.query }),
}));
vi.mock('@/lib/workspace/vector-index.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/vector-index.mjs')>(),
  workspaceVectorIndex: () => ({ namespace: () => ({ query: storage.match, upsert: storage.upsert, delete: storage.remove }) }),
  workspaceVectorNamespace: (id: string) => id,
}));

it('passes spreadsheet institution labels to indexing and leaves missing labels blank', async () => {
  const query = vi.fn().mockResolvedValueOnce({ rows: [{ id: 'source' }] }).mockResolvedValueOnce({ rows: [] });
  const { source, rows } = await storeWorkspaceSource({ query }, 'workspace', 'Courses.xlsx', [
    { name: 'Courses', headers: ['Program', ' institution '], rows: [
      ['Design', 'Northstar College'], ['Computing', ' Harbour University '], ['History', ''],
    ] },
    { name: 'Intakes', headers: ['Program', 'Month'], rows: [['Music', 'September']] },
  ]);

  expect(source.institutions).toEqual(['Harbour University', 'Northstar College']);
  expect(rows.map(({ institution }) => institution)).toEqual(['Northstar College', 'Harbour University', '', '']);
});

it('removes only vectors from the old website import if its rows are replaced while indexing', async () => {
  const retired = '33a98327-8c88-43bb-8d06-8c0669868d07';
  const alreadyRemoved = 'e7dd7d8e-20c1-4cd6-abdf-dda4097d0838';
  const replacement = '4cda4f14-0f83-47f1-b442-78d9e4cbfd8a';
  const indexed = new Set([replacement]);
  storage.query.mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rows: [{ id: retired }] })
    .mockResolvedValueOnce({ rows: [] });
  storage.upsert.mockImplementation(async (rows: { id: string }[]) => rows.forEach(row => indexed.add(row.id)));
  storage.remove.mockImplementation(async (ids: string[]) => ids.forEach(id => indexed.delete(id)));

  await indexWorkspaceSource('workspace', 'source', [
    { id: retired, excerpt: 'Old admission deadline', institution: 'Sample University' },
    { id: alreadyRemoved, excerpt: 'Earlier admission deadline', institution: 'Sample University' },
  ]);

  expect(storage.upsert).toHaveBeenCalledWith([expect.objectContaining({ id: retired })]);
  expect(storage.remove).toHaveBeenCalledWith([retired]);
  expect([...indexed]).toEqual([replacement]);
});

it('does not index job rows that were superseded by a website refresh', async () => {
  const query = vi.fn().mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({ rows: [] });
  storage.upsert.mockClear();
  storage.remove.mockClear();

  await indexCurrentWorkspaceRows({ query }, 'workspace', 'source', ['superseded-row']);

  expect(query).toHaveBeenLastCalledWith(expect.stringContaining('r.id = ANY'), ['workspace', 'source', ['superseded-row']]);
  expect(storage.upsert).not.toHaveBeenCalled();
  expect(storage.remove).not.toHaveBeenCalled();
});

it('searches the saved rows by keyword and marks Vector unavailable after an outage', async () => {
  const saved = { id: 'row', title: 'Admissions.csv', excerpt: 'Computing', page: false };
  storage.read.mockReset().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [saved] });
  storage.match.mockRejectedValueOnce(new Error('Connection reset'));

  const result = await searchWorkspaceRows('workspace', 'Which Computing courses are available?');

  expect(result).toMatchObject({ rows: [saved], vectorLimited: true });
  expect(storage.read.mock.calls[1][1][2]).toEqual([]);
});

it('includes legacy paused sources in institution-scoped chat searches', async () => {
  const institution = 'Northstar College';
  const evidence = { id: 'row', institution, title: 'Admissions.csv', excerpt: 'Computing', page: false };
  storage.read.mockReset()
    .mockImplementationOnce(async (sql: string) => ({ rows: /\benabled\b/i.test(sql) ? [] : [{ institution }] }))
    .mockImplementationOnce(async (sql: string) => ({ rows: /\benabled\b/i.test(sql) ? [] : [evidence] }));
  storage.match.mockResolvedValueOnce([{ id: evidence.id, score: 0.85 }]);

  const result = await searchWorkspaceRows('workspace', 'Does Northstar College offer Computing?');

  expect(result.rows).toEqual([evidence]);
  expect(result.institutions).toEqual([institution]);
  expect(storage.match).toHaveBeenCalledWith(expect.objectContaining({ filter: expect.stringMatching(/^institution = '[a-f\d]+'$/) }));
  expect(storage.read).toHaveBeenCalledTimes(2);
  expect(storage.read.mock.calls[1][1]).toEqual(['workspace', expect.any(String), ['row'], ['northstar college'], 6]);
});
