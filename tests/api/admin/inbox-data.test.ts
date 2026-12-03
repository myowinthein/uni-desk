import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/admin/sessions/route';
import { isAdminQueueEvent } from '@/lib/admin-inbox-events';

const fixtures = vi.hoisted(() => ({
  redisReads: [] as string[], values: new Map<string, unknown>(), active: new Set<string>(),
  index: vi.fn(), verification: vi.fn(),
}));

vi.mock('@/lib/admin-auth', () => ({ verifyAdminToken: fixtures.verification }));
vi.mock('@/lib/guest-lifetime', () => ({
  activeGuestIds: async () => fixtures.active,
  activeGuestExpiry: async (id: string) => fixtures.active.has(id) ? 9999999999999 : null,
}));
vi.mock('@/lib/redis', () => {
  const read = (key: string) => {
    fixtures.redisReads.push(key);
    return fixtures.values.get(key) ?? null;
  };
  return {
    SESSIONS_ACTIVE_KEY: 'sessions',
    sessionModeKey: (id: string) => `mode:${id}`,
    sessionMetaKey: (id: string) => `meta:${id}`,
    leadKey: (id: string) => `lead:${id}`,
    redis: {
      zrange: fixtures.index,
      zscore: (_key: string, id: string) => read(`score:${id}`),
      get: read,
      pipeline: () => {
        const keys: string[] = [];
        return { get: (key: string) => keys.push(key), exec: async () => keys.map(read) };
      },
    },
  };
});

const first = '550e8400-e29b-41d4-a716-446655440000';
const second = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';
const ended = '24ada9a9-c5cc-433d-a0ae-be7d2d078c8f';

function request(query: string) {
  return new NextRequest(`http://localhost/api/admin/sessions?${query}`);
}

beforeEach(() => {
  fixtures.redisReads.length = 0;
  fixtures.values.clear();
  fixtures.active.clear();
  fixtures.verification.mockReset().mockResolvedValue(true);
  fixtures.index.mockReset();
});

it('counts active waiting chats without reading profiles, messages or ownership for other modes', async () => {
  fixtures.active.add('active-guest');
  fixtures.index.mockResolvedValue([first, 10, second, 9, ended, 8]);
  fixtures.values.set(`mode:${first}`, 'requested');
  fixtures.values.set(`mode:${second}`, 'requested');
  fixtures.values.set(`mode:${ended}`, 'ended');
  fixtures.values.set(`meta:${first}`, { guestId: 'active-guest' });
  fixtures.values.set(`meta:${second}`, { guestId: 'expired-guest' });

  const response = await GET(request('view=queue'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ waiting: 1, ids: [first] });
  expect(fixtures.redisReads).toEqual([`mode:${first}`, `mode:${second}`, `mode:${ended}`, `meta:${first}`, `meta:${second}`]);
});

it('rejects unauthorized row refreshes and avoids reading an expired guest’s profile', async () => {
  fixtures.values.set(`meta:${second}`, { guestId: 'expired-guest' });
  fixtures.values.set(`score:${second}`, 10);
  fixtures.verification.mockResolvedValueOnce(false).mockResolvedValue(true);

  expect((await GET(request(`id=${second}`))).status).toBe(401);
  expect(fixtures.redisReads).toEqual([]);
  expect(await (await GET(request(`id=${second}`))).json()).toBeNull();
  expect(fixtures.redisReads).not.toContain('lead:expired-guest');
});

it('keeps a handoff and profile changes live on other sections while filtering ordinary transcript activity', () => {
  expect(isAdminQueueEvent(JSON.stringify({ kind: 'session', id: first }))).toBeFalsy();
  expect(isAdminQueueEvent(JSON.stringify({ kind: 'session', id: first, queueChanged: true }))).toBe(true);
  expect(isAdminQueueEvent(JSON.stringify({ kind: 'leads' }))).toBe(true);
  expect(isAdminQueueEvent('update')).toBe(true);
});
