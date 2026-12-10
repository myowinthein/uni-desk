import { beforeEach, expect, it, vi } from 'vitest';
import { RedisServiceError } from '@/lib/redis-error';
import { saveWebsiteDraft, withWebsiteImportLock, type WebsiteDraft } from '@/lib/website-import-state';

const redis = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), eval: vi.fn() }));
vi.mock('@/lib/redis', () => ({ redis }));

beforeEach(() => vi.resetAllMocks());

it('retries saving the same website preview after a lost Redis response', async () => {
  const draft: WebsiteDraft = { id: 'import', status: 'review', pages: [], links: [], failed: 0 };
  redis.set.mockRejectedValueOnce(new RedisServiceError('temporary', true)).mockResolvedValueOnce('OK');

  await expect(saveWebsiteDraft(null, draft)).resolves.toBe('OK');
  expect(redis.set).toHaveBeenCalledTimes(2);
  expect(redis.set.mock.calls[1]).toEqual(redis.set.mock.calls[0]);
});

it.each(['our-import', 'another-import'])('checks who holds the lock after a lost Redis response (%s)', async (owner) => {
  const error = new RedisServiceError('temporary', true);
  redis.set.mockRejectedValueOnce(error);
  redis.get.mockResolvedValueOnce(owner);
  redis.eval.mockResolvedValueOnce(1);
  const run = vi.fn().mockResolvedValue('preview');
  const result = withWebsiteImportLock(null, 'our-import', run);

  if (owner === 'our-import') {
    await expect(result).resolves.toBe('preview');
    expect(run).toHaveBeenCalledOnce();
    expect(redis.eval).toHaveBeenCalledOnce();
  } else {
    await expect(result).rejects.toBe(error);
    expect(run).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  }
  expect(redis.set).toHaveBeenCalledOnce();
});
