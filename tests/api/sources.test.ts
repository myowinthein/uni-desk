import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { SourceEntry } from '@/lib/types';
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth';

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule());
import { verifyAdminToken } from '@/lib/admin-auth';

const { list, get, set, evaluate, index, remove } = vi.hoisted(() => {
  const list: SourceEntry[] = [];
  return {
    list,
    get: vi.fn(() => [...list]),
    set: vi.fn(),
    evaluate: vi.fn((_script: string, _keys: string[], [action, filename, entry]: string[]) => {
      if (action !== 'add') throw new Error('Unexpected catalog action');
      if (list.some(source => source.filename === filename)) return 2;
      list.push(JSON.parse(entry));
      return 1;
    }),
    index: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('@/lib/vector', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vector')>(), indexSource: index, deleteSourceVectors: remove,
}));
vi.mock('@/lib/redis', () => ({
  redis: { get, set, eval: evaluate, del: vi.fn() }, SOURCES_KEY: 'sources:list',
}));

import { GET, POST } from '@/app/api/sources/route';

function makeReq(csv: string, filename = 'test.csv') {
  return new NextRequest('http://localhost/api/sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'admin_token=t' },
    body: JSON.stringify({ csv, filename }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  list.length = 0;
  vi.mocked(verifyAdminToken).mockResolvedValue(true);
  index.mockResolvedValue(1);
});

describe('platform source uploads', () => {
  it('lists existing sources without exposing the stored sheets', async () => {
    list.push({ id: 'old', filename: 'old.csv', rowCount: 2, uploadedAt: '2026-12-01', chunkCount: 1 });
    expect(await (await GET()).json()).toEqual(list);
  });

  it('rejects unauthenticated writes', async () => {
    vi.mocked(verifyAdminToken).mockResolvedValue(false);
    expect((await POST(makeReq('Name,Age\nAlice,30'))).status).toBe(401);
    expect(index).not.toHaveBeenCalled();
  });

  it('preserves quoted values in the catalog copy and indexes the same workbook data', async () => {
    const response = await POST(makeReq('# Sheet: Programs\nProgram,Notes\nMBA,"Study in Bristol, UK"\n\n# Sheet: Fees\nProgram,Cost\nMBA,50000', 'workbook.xlsx'));
    expect(response.status).toBe(200);
    const [source] = await response.json();
    expect(source).toMatchObject({ rowCount: 2, parsed: true, enabled: true });
    expect(set).toHaveBeenCalledWith(`sources:sheets:${source.id}`, [
      { name: 'Programs', headers: ['Program', 'Notes'], rows: [['MBA', 'Study in Bristol, UK']] },
      { name: 'Fees', headers: ['Program', 'Cost'], rows: [['MBA', '50000']] },
    ]);
    expect(index.mock.calls[0][2]).toContain('"MBA","Study in Bristol, UK"');
  });

  it('rejects a header-only file before creating a source', async () => {
    expect((await POST(makeReq('Name,Age'))).status).toBe(400);
    expect(set).not.toHaveBeenCalled();
  });

  it('does not publish a source when indexing fails', async () => {
    index.mockRejectedValueOnce(new Error('index unavailable'));
    expect((await POST(makeReq('Name,Age\nAlice,30'))).status).toBe(503);
    expect(evaluate).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
  });
});
