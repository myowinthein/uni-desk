import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { DELETE, GET } from '@/app/api/workspace/sources/[id]/route';

const backend = vi.hoisted(() => ({ session: vi.fn(), query: vi.fn(), publish: vi.fn(), removeVectors: vi.fn() }));
const ownerId = '550e8400-e29b-41d4-a716-446655440000';
const id = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';
const params = { params: { id } };

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: backend.session }));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: backend.query }) }));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: backend.publish, workspaceEventOrigin: vi.fn() }));
vi.mock('@/lib/workspace/sources', () => ({ removeWorkspaceVectors: backend.removeVectors }));

function sourceRequest(method: 'DELETE' | 'GET') {
  return new NextRequest(`http://localhost/api/workspace/sources/${id}`, {
    method, headers: { 'x-uni-desk-workspace': ownerId },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  backend.session.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date('2028-01-01') });
});

it('excludes shared catalog sources from deletion and leaves their index intact', async () => {
  backend.query.mockResolvedValue({ rowCount: 0 });

  const response = await DELETE(sourceRequest('DELETE'), params);

  expect(backend.query).toHaveBeenCalledWith(expect.stringMatching(/workspace_id = \$1 AND id = \$2 AND NOT inherited/), [ownerId, id]);
  expect(response.status).toBe(404);
  expect(backend.publish).not.toHaveBeenCalled();
  expect(backend.removeVectors).not.toHaveBeenCalled();
});

it('removes a workspace upload and updates its index and listeners', async () => {
  backend.query.mockResolvedValue({ rowCount: 1 });

  const response = await DELETE(sourceRequest('DELETE'), params);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ removed: true });
  expect(backend.removeVectors).toHaveBeenCalledWith(ownerId, id);
  expect(backend.publish).toHaveBeenCalledWith(ownerId, expect.objectContaining({ kind: 'sources', sourceId: id, removed: true }));
});

it('allows the workspace to preview a shared catalog source', async () => {
  const preview = { sheets: [{ name: 'Courses', headers: ['Program'], rows: [['Computing']] }] };
  backend.query.mockResolvedValue({ rowCount: 1, rows: [preview] });

  const response = await GET(sourceRequest('GET'), params);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(preview);
  expect(backend.query).toHaveBeenCalledWith('SELECT sheets FROM workspace_source WHERE workspace_id = $1 AND id = $2', [ownerId, id]);
});
