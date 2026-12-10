import { EventEmitter } from 'node:events';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, runtime } from '@/app/api/workspace/stream/route';

const mocks = vi.hoisted(() => ({
  session: vi.fn(), verifyAdmin: vi.fn(), query: vi.fn(), createSubscriber: vi.fn(),
}));
vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: mocks.session }));
vi.mock('@/lib/admin-auth', () => ({ verifyAdminToken: mocks.verifyAdmin }));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: mocks.query }) }));
vi.mock('@/lib/pubsub', () => ({ createSubscriber: mocks.createSubscriber }));

const owner = '550e8400-e29b-41d4-a716-446655440000';
const channel = `workspace:${owner}:events`;
const lifetime = 30_000;

function request(params: Record<string, string>) {
  const url = new URL('http://localhost/api/workspace/stream');
  url.search = new URLSearchParams(params).toString();
  return new NextRequest(url);
}

function subscriber() {
  const sub = Object.assign(new EventEmitter(), {
    subscribe: vi.fn().mockResolvedValue(undefined),
    unsubscribe: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  });
  mocks.createSubscriber.mockReturnValue(sub);
  return sub;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  const expiresAt = new Date(Date.now() + lifetime);
  mocks.session.mockResolvedValue({ id: owner, email: '', expiresAt });
  mocks.query.mockResolvedValue({ rows: [{ expiresAt }] });
});
afterEach(() => vi.useRealTimers());

it('starts no subscription for an outdated workspace key', async () => {
  const response = await GET(request({ workspaceKey: 'previous-workspace' }));

  expect(response.status).toBe(401);
  expect(mocks.createSubscriber).not.toHaveBeenCalled();
});

it('subscribes to the verified workspace and closes the stream at expiry', async () => {
  const sub = subscriber();
  const response = await GET(request({ workspaceKey: owner }));
  const reader = response.body!.getReader();

  expect(runtime).toBe('nodejs');
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  expect(sub.subscribe).toHaveBeenCalledExactlyOnceWith(channel);
  expect((await reader.read()).done).toBe(false);
  const closed = reader.read();
  await vi.advanceTimersByTimeAsync(lifetime);
  expect(await closed).toEqual({ done: true, value: undefined });
  expect(sub.unsubscribe).toHaveBeenCalledOnce();
  expect(sub.disconnect).toHaveBeenCalledOnce();
  reader.releaseLock();
});

it('reevaluates admin authorization for a live support stream using the original request', async () => {
  const sub = subscriber();
  const supportRequest = request({ workspace: owner });
  mocks.verifyAdmin.mockResolvedValue(true);
  const response = await GET(supportRequest);
  const reader = response.body!.getReader();

  expect(sub.subscribe).toHaveBeenCalledExactlyOnceWith(channel);
  expect((await reader.read()).done).toBe(false);
  expect(mocks.session).not.toHaveBeenCalled();
  mocks.verifyAdmin.mockResolvedValue(false);
  sub.emit('message', channel, '{"kind":"thread"}');

  expect(await reader.read()).toEqual({ done: true, value: undefined });
  expect(mocks.verifyAdmin.mock.calls).toEqual([[supportRequest], [supportRequest], [supportRequest]]);
  reader.releaseLock();
});
