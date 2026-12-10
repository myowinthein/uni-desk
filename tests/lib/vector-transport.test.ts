import { afterEach, expect, it, vi } from 'vitest';
import { workspaceVectorIndex } from '@/lib/workspace/vector-index.mjs';

afterEach(() => vi.unstubAllGlobals());

it.each([
  [429, 'too many requests', 'busy'],
  [429, 'daily quota exceeded', 'capacity'],
  [401, 'private provider details', 'configuration'],
  [422, 'invalid vector dimension', 'input'],
  [404, 'Namespace example does not exist', 'missing'],
])('keeps the Vector provider status %s and classifies the response without replaying the request', async (status, error, issue) => {
  const fetch = vi.fn().mockImplementation(async () => Response.json({ error }, { status, headers: { 'Retry-After': '37' } }));
  vi.stubGlobal('fetch', fetch);

  await expect(workspaceVectorIndex()!.namespace('workspace-fixture').query({ data: 'Fictional admissions', topK: 1 }))
    .rejects.toMatchObject({ issue, status, message: 'Vector operation failed' });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe('https://test-vector.upstash.io/query-data/workspace-fixture');
});

it('avoids replaying a removal after its response is lost', async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError('connection lost'));
  vi.stubGlobal('fetch', fetch);

  await expect(workspaceVectorIndex()!.deleteNamespace('workspace-fixture')).rejects.toMatchObject({ issue: 'temporary' });
  expect(fetch).toHaveBeenCalledOnce();
});
