import { expect, it, vi } from 'vitest';
import { createAdminDataCache } from '@/app/admin/admin-data';

it('coalesces reads and keeps a confirmed update over a late response', async () => {
  const cache = createAdminDataCache();
  const key = 'account';
  const update = vi.fn();
  cache.watch(key, update);
  let finishOld!: (value: string) => void;
  const old = new Promise<string>(resolve => { finishOld = resolve; });
  const load = vi.fn((_signal: AbortSignal) => old);
  const first = expect(cache.read(key, 0, load)).rejects.toMatchObject({ name: 'AbortError' });
  const second = expect(cache.read(key, 0, load)).rejects.toMatchObject({ name: 'AbortError' });
  expect(load).toHaveBeenCalledOnce();

  cache.set(key, 'confirmed username');
  expect(load.mock.calls[0][0].aborted).toBe(true);
  finishOld('old username');
  await Promise.all([first, second]);

  expect(cache.get(key)).toBe('confirmed username');
  expect(update).toHaveBeenCalledOnce();
});

it('does not repopulate cleared admin data when an outstanding read completes', async () => {
  const cache = createAdminDataCache();
  const key = 'directory';
  const update = vi.fn();
  cache.watch(key, update);
  let finishOld!: (value: string) => void;
  const old = new Promise<string>(resolve => { finishOld = resolve; });
  const load = vi.fn((_signal: AbortSignal) => old);
  const pending = expect(cache.read(key, 0, load)).rejects.toMatchObject({ name: 'AbortError' });

  cache.clear();
  expect(load.mock.calls[0][0].aborted).toBe(true);
  finishOld('cleared directory');
  await pending;

  expect(cache.get(key)).toBeUndefined();
  expect(update).not.toHaveBeenCalled();
  await expect(cache.read(key, 0, async () => 'new directory')).resolves.toBe('new directory');
  expect(cache.get(key)).toBe('new directory');
  expect(update).toHaveBeenCalledOnce();
});

it('checks the catalog again after an uncertain write while an older list request is pending', async () => {
  const cache = createAdminDataCache();
  let finishOld!: (value: string[]) => void;
  const old = new Promise<string[]>(resolve => { finishOld = resolve; });
  const load = vi.fn((_signal: AbortSignal) => old);
  const pending = expect(cache.read('sources', 60_000, load)).rejects.toMatchObject({ name: 'AbortError' });

  const current = ['existing.csv', 'uploaded.csv'];
  await expect(cache.read('sources', 60_000, async () => current, { refresh: true })).resolves.toEqual(current);
  expect(load.mock.calls[0][0].aborted).toBe(true);

  finishOld(['existing.csv']);
  await pending;
  expect(cache.get('sources')).toEqual(current);
});
