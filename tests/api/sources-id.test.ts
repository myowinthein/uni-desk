import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { SourceEntry } from '@/lib/types';
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth';

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule());
import { verifyAdminToken } from '@/lib/admin-auth';

const { list, get, evaluate, remove } = vi.hoisted(() => {
  const list: SourceEntry[] = [];
  return {
    list,
    get: vi.fn(() => [...list]),
    evaluate: vi.fn((_script: string, _keys: string[], [action, id]: string[]) => {
      const position = list.findIndex(source => source.id === id);
      if (position === -1) return 0;
      if (action === 'retire') list[position] = { ...list[position], removing: true };
      else if (action === 'remove') list.splice(position, 1);
      else throw new Error('Unexpected catalog action');
      return 1;
    }),
    remove: vi.fn(),
  };
});
vi.mock('@/lib/vector', () => ({ deleteSourceVectors: remove }));
vi.mock('@/lib/redis', () => ({ redis: { get, eval: evaluate, del: vi.fn() }, SOURCES_KEY: 'sources:list' }));

import { DELETE } from '@/app/api/sources/[id]/route';

function makeReq() {
  return new NextRequest('http://localhost/api/sources/a', {
    method: 'DELETE',
    headers: { Cookie: 'admin_token=t' },
  });
}

const target = { params: { id: 'a' } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verifyAdminToken).mockResolvedValue(true);
  remove.mockResolvedValue(undefined);
  list.splice(0, list.length,
    { id: 'a', filename: 'a.csv', rowCount: 3, uploadedAt: '2026-12-01', chunkCount: 2 },
    { id: 'b', filename: 'b.csv', rowCount: 5, uploadedAt: '2026-12-01', chunkCount: 3 },
  );
});

describe('source mutations', () => {
  it('rejects deletion without an admin session', async () => {
    vi.mocked(verifyAdminToken).mockResolvedValue(false);
    expect((await DELETE(makeReq(), target)).status).toBe(401);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('returns 404 and keeps the index untouched for an unknown source', async () => {
    const response = await DELETE(makeReq(), { params: { id: 'missing' } });
    expect(response.status).toBe(404);
    expect(evaluate).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps failed removals in the catalog marked for removal until they are retried', async () => {
    remove.mockRejectedValueOnce(new Error('index unavailable'));
    expect((await DELETE(makeReq(), target)).status).toBe(503);
    expect(list).toMatchObject([{ id: 'a', removing: true }, { id: 'b' }]);
    const retry = await DELETE(makeReq(), target);
    expect(await retry.json()).toMatchObject([{ id: 'b' }]);
    expect(remove).toHaveBeenCalledWith('a', 2);
  });
});
