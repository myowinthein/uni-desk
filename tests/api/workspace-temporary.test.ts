import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/workspace/temporary/route';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(), create: vi.fn(), cleanup: vi.fn(), eval: vi.fn(), waitUntil: vi.fn(),
}));

vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));
vi.mock('@/lib/redis', () => ({ redis: { eval: mocks.eval } }));
vi.mock('@/lib/workspace/temporary', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/temporary')>(),
  temporarySession: mocks.lookup,
  createTemporaryWorkspace: mocks.create,
  cleanupTemporaryWorkspaces: mocks.cleanup,
}));

function start() {
  return POST(new NextRequest('https://uni-desk.test/api/workspace/temporary', {
    method: 'POST', headers: { origin: 'https://uni-desk.test', host: 'uni-desk.test' },
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lookup.mockResolvedValue(null);
  mocks.eval.mockResolvedValue(0);
  mocks.cleanup.mockResolvedValue({ removed: 0, failed: 0, more: false });
});

it('creates a workspace with its own seed and a secure temporary cookie', async () => {
  const seed = { workspaceKey: 'fixture-workspace', studentId: 'primary' };
  mocks.create.mockResolvedValue({ token: 'fixture-token', seed });

  const response = await start();

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ ready: true, seed });
  expect(response.cookies.get('uni_desk_temporary')).toMatchObject({
    value: 'fixture-token', maxAge: 4 * 60 * 60, httpOnly: true, secure: true, sameSite: 'lax', path: '/',
  });
  expect(mocks.eval).toHaveBeenCalledBefore(mocks.create);
  expect(mocks.create).toHaveBeenCalledOnce();
  expect(mocks.cleanup).toHaveBeenCalledExactlyOnceWith(3);
  expect(mocks.waitUntil).toHaveBeenCalledOnce();
});

it('reuses an active workspace without consuming creation quota', async () => {
  mocks.lookup.mockResolvedValue({ id: 'existing', expiresAt: new Date(Date.now() + 60_000) });
  const response = await start();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ready: true });
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(mocks.eval).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});

it('returns a quota rejection without creating a workspace or issuing a cookie', async () => {
  mocks.eval.mockResolvedValue(1);
  const response = await start();

  expect(response.status).toBe(429);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.cleanup).not.toHaveBeenCalled();
});
