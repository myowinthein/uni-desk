import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/guest/route';

const mockRedis = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    store,
    set: vi.fn(async (key: string, value: string) => { store.set(key, value); return 'OK'; }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
  };
});
vi.mock('@/lib/redis', () => ({ redis: mockRedis }));

beforeEach(() => {
  mockRedis.store.clear();
  vi.clearAllMocks();
});

function request(headers: HeadersInit = {}) {
  return new NextRequest('https://uni-desk.example/api/guest', { method: 'POST', headers });
}

it('issues a private cookie and resumes the same identity on a return visit', async () => {
  const response = await POST(request());
  const { guestId } = await response.json();
  const cookie = response.cookies.get('uni_desk_guest')!;
  expect(cookie.value).not.toContain(guestId);
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  expect([...mockRedis.store.keys()][0]).not.toContain(cookie.value);

  const resumed = await POST(request({ Cookie: `uni_desk_guest=${cookie.value}` }));
  expect(await resumed.json()).toEqual({ guestId });
  expect(mockRedis.set).toHaveBeenCalledOnce();
})

it('gives a fresh browser its own guest ID rather than trusting a supplied legacy identifier', async () => {
  const first = await POST(request());
  const { guestId } = await first.json();
  const second = await POST(new NextRequest('https://uni-desk.example/api/guest', {
    method: 'POST', body: JSON.stringify({ guestId }),
  }));
  expect((await second.json()).guestId).not.toBe(guestId);
})
