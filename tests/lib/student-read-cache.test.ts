import { expect, it, vi } from 'vitest';
import { createStudentReadCache, studentThreadFreshMs } from '@/app/workspace/student-read-cache';

it('reuses a seeded thread until its freshness window elapses', async () => {
  let now = 1000;
  const cache = createStudentReadCache(['thread:active'], () => now);
  const load = vi.fn().mockResolvedValue('new thread');
  const apply = vi.fn();

  await cache.read('thread:active', studentThreadFreshMs, load, apply);
  expect(load).not.toHaveBeenCalled();

  now += studentThreadFreshMs;
  await cache.read('thread:active', studentThreadFreshMs, load, apply);
  expect(load).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith('new thread');
});

it('coalesces live invalidations during a pending read and discards the older response', async () => {
  let finishOld!: (value: string) => void;
  const prior = new Promise<string>(resolve => { finishOld = resolve; });
  const load = vi.fn().mockReturnValueOnce(prior).mockResolvedValueOnce('recent reply');
  const apply = vi.fn();
  const cache = createStudentReadCache();

  const first = cache.read('thread:active', studentThreadFreshMs, load, apply);
  cache.invalidate('thread:active');
  cache.invalidate('thread:active');
  const second = cache.read('thread:active', studentThreadFreshMs, load, apply);
  expect(second).toBe(first);
  expect(load).toHaveBeenCalledTimes(1);
  finishOld('old reply');
  await second;

  expect(load).toHaveBeenCalledTimes(2);
  expect(apply.mock.calls).toEqual([['recent reply']]);
});

it('rechecks inactive resources after a missed event window', async () => {
  const cache = createStudentReadCache(['roster', 'list:primary', 'thread:previous']);
  const load = vi.fn().mockResolvedValue('updated conversation');
  const apply = vi.fn();

  cache.invalidateAll();
  cache.remember('roster');
  await cache.read('thread:previous', studentThreadFreshMs, load, apply);

  expect(apply).toHaveBeenCalledExactlyOnceWith('updated conversation');
  expect(cache.isFresh('list:primary', studentThreadFreshMs)).toBe(false);
  expect(cache.isFresh('roster', studentThreadFreshMs)).toBe(true);
});

it('refreshes saved data when the browser clock has moved behind its timestamp', async () => {
  const key = 'thread:active';
  const cache = createStudentReadCache([key], () => 1000, { [key]: 20_000 });
  const apply = vi.fn();

  await cache.read(key, studentThreadFreshMs, async () => 'current thread', apply);

  expect(apply).toHaveBeenCalledExactlyOnceWith('current thread');
  expect(cache.timestamps()).toEqual({ [key]: 1000 });
});

it('restarts an in-flight thread read after a metadata change and keeps idle threads fresh', async () => {
  let now = 1000;
  let finishOld!: (value: string) => void;
  const cache = createStudentReadCache(['thread:active', 'thread:idle'], () => now);
  const loadIdle = vi.fn().mockResolvedValue('idle');
  const loadActive = vi.fn().mockReturnValueOnce(new Promise<string>(resolve => { finishOld = resolve; }))
    .mockResolvedValueOnce('reply with updated title');
  const apply = vi.fn();
  cache.invalidatePending('thread:idle');
  await cache.read('thread:idle', studentThreadFreshMs, loadIdle, apply);
  expect(loadIdle).not.toHaveBeenCalled();

  now += studentThreadFreshMs;
  const pending = cache.read('thread:active', studentThreadFreshMs, loadActive, apply);
  cache.invalidatePending('thread:active');
  finishOld('reply with old title');
  await pending;

  expect(loadActive).toHaveBeenCalledTimes(2);
  expect(apply.mock.calls).toEqual([['reply with updated title']]);
});

it('discards a slow read after a confirmed update and can still refresh the thread', async () => {
  const key = 'thread:active';
  const cache = createStudentReadCache([key]);
  let finishOld!: (value: string) => void;
  const prior = new Promise<string>(resolve => { finishOld = resolve; });
  const load = vi.fn().mockReturnValueOnce(prior).mockResolvedValueOnce('fresh reply');
  const apply = vi.fn();
  const pending = cache.read(key, 0, load, apply);

  cache.fence(key);
  finishOld('reply from before the update');
  await pending;

  expect(apply).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledOnce();

  await cache.read(key, 0, load, apply);
  expect(apply).toHaveBeenCalledExactlyOnceWith('fresh reply');
  expect(load).toHaveBeenCalledTimes(2);
});

it('prevents a late response from repopulating an ended workspace', async () => {
  let finishRead!: (value: string) => void;
  const prior = new Promise<string>(resolve => { finishRead = resolve; });
  const load = vi.fn((_signal: AbortSignal) => prior);
  const apply = vi.fn();
  const cache = createStudentReadCache();

  const pending = cache.read('roster', studentThreadFreshMs, load, apply);
  cache.close();
  expect(load.mock.calls[0][0].aborted).toBe(true);
  finishRead('closed workspace profile');
  await pending;
  await cache.read('roster', studentThreadFreshMs, load, apply);

  expect(apply).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledTimes(1);
});
