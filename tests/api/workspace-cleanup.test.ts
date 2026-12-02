import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/workspace/cleanup/route';
import { cleanupExpiredGuests } from '@/lib/timed-guest-chat';
import { cleanupTemporaryWorkspaces } from '@/lib/workspace/temporary';

vi.mock('@/lib/timed-guest-chat', () => ({ cleanupExpiredGuests: vi.fn() }));
vi.mock('@/lib/workspace/temporary', () => ({ cleanupTemporaryWorkspaces: vi.fn() }));

const request = (secret = 'cron-fixture') => new NextRequest('http://localhost/api/workspace/cleanup', {
  headers: { authorization: `Bearer ${secret}` },
});

const fetchVector = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CRON_SECRET', 'cron-fixture');
  vi.stubEnv('WORKSPACE_DATABASE_URL', 'postgresql://test-only');
  vi.stubGlobal('fetch', fetchVector);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(cleanupTemporaryWorkspaces).mockResolvedValue({ removed: 0, failed: 0, more: false });
  vi.mocked(cleanupExpiredGuests).mockResolvedValue(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('rejects unauthorized invocations before making storage calls', async () => {
  expect((await GET(request('wrong-secret'))).status).toBe(401);
  expect(fetchVector).not.toHaveBeenCalled();
  expect(cleanupTemporaryWorkspaces).not.toHaveBeenCalled();
  expect(cleanupExpiredGuests).not.toHaveBeenCalled();
});

it('reads at most one Vector record even when there is nothing to clean up', async () => {
  fetchVector.mockResolvedValueOnce(Response.json({ result: { nextCursor: '0', vectors: [{ id: 'fixture' }] } }));
  const response = await GET(request());

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ removed: 0, failed: 0, more: false, expiredGuests: 0 });
  expect(fetchVector).toHaveBeenCalledTimes(1);
  const [url, options] = fetchVector.mock.calls[0];
  expect(String(url)).toBe('https://test-vector.upstash.io/range');
  expect(JSON.parse(String(options?.body))).toMatchObject({
    cursor: '0', limit: 1, includeData: false, includeMetadata: false, includeVectors: false,
  });
});

it('preserves the cleanup result when the Vector check receives a 404', async () => {
  fetchVector.mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.mocked(cleanupTemporaryWorkspaces).mockResolvedValueOnce({ removed: 2, failed: 0, more: false });
  vi.mocked(cleanupExpiredGuests).mockResolvedValueOnce(3);

  const response = await GET(request());

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ removed: 2, failed: 0, more: false, expiredGuests: 3 });
  expect(fetchVector).toHaveBeenCalledTimes(1);
  expect(console.warn).toHaveBeenCalledWith('Daily Vector read failed.');
});
