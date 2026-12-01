import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/guest/route';
import { DEMO_PROGRAMS } from '@/lib/demo-admissions';
import type { LeadData } from '@/lib/types';

const mockRedis = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const scores = new Map<string, number>();
  return {
    store, scores,
    multi: () => ({
      set: (key: string, value: unknown) => store.set(key, value),
      zadd: (_key: string, { score, member }: { score: number; member: string }) => scores.set(member, score),
      exec: async () => ['OK', 'OK', 1, 1],
    }),
    zscore: async (_key: string, member: string) => scores.get(member) ?? null,
    set: vi.fn(async (key: string, value: string) => { store.set(key, value); return 'OK'; }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
  };
});
vi.mock('@/lib/redis', () => ({ redis: mockRedis, LEADS_ALL_KEY: 'leads:all', leadKey: (id: string) => `lead:${id}` }));

beforeEach(() => {
  mockRedis.store.clear();
  mockRedis.scores.clear();
  vi.clearAllMocks();
});

function request(headers: HeadersInit = {}) {
  return new NextRequest('https://uni-desk.example/api/guest', { method: 'POST', headers });
}

it('issues a private cookie and preserves an edited sample profile on a return visit', async () => {
  const response = await POST(request());
  const session = await response.json();
  const { guestId } = session;
  const cookie = response.cookies.get('uni_desk_guest')!;
  expect(cookie.value).not.toContain(guestId);
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  expect([...mockRedis.store.keys()][0]).not.toContain(cookie.value);

  const profileKey = `lead:${guestId}`;
  const profile = mockRedis.store.get(profileKey) as LeadData;
  expect(profile).toMatchObject({ guestId, name: expect.stringMatching(/\S/), temporary: true });
  expect(Object.values(DEMO_PROGRAMS)).toContain(profile.programOfInterest);
  const editedProfile = { ...profile, name: 'Test student', programOfInterest: '' };
  mockRedis.store.set(profileKey, editedProfile);

  const resumed = await POST(request({ Cookie: `uni_desk_guest=${cookie.value}` }));
  expect(await resumed.json()).toEqual(session);
  expect(mockRedis.store.get(profileKey)).toEqual(editedProfile);
  expect(session.maxExpiresAt - session.expiresAt).toBe(3 * 3_600_000);
})

it('gives a fresh browser its own guest ID rather than trusting a supplied legacy identifier', async () => {
  const first = await POST(request());
  const { guestId } = await first.json();
  const second = await POST(new NextRequest('https://uni-desk.example/api/guest', {
    method: 'POST', body: JSON.stringify({ guestId }),
  }));
  expect((await second.json()).guestId).not.toBe(guestId);
})

it('starts a new identity when the former session has expired', async () => {
  const first = await POST(request());
  const { guestId } = await first.json();
  const cookie = first.cookies.get('uni_desk_guest')!;
  mockRedis.scores.set(guestId, Date.now() - 1);
  const second = await POST(request({ Cookie: `uni_desk_guest=${cookie.value}` }));
  expect((await second.json()).guestId).not.toBe(guestId);
});
