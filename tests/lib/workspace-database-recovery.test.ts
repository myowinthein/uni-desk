import { afterEach, expect, it, vi } from 'vitest';
import { workspaceApi, workspaceInvalidatedEvent } from '@/app/workspace/client-api';
import { classifyWorkspaceDatabaseError, readVerifiedSession, WorkspaceDatabaseError, workspaceReadRetryHeader } from '@/lib/workspace/database-error.mjs';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function unavailable(retry: boolean) {
  return Response.json({ error: 'Could not reach the workspace.' }, {
    status: 503, headers: retry ? { [workspaceReadRetryHeader]: '1' } : {},
  });
}

it('retries a marked background read once', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockResolvedValueOnce(unavailable(true)).mockResolvedValueOnce(Response.json({ name: 'Test workspace' }));
  vi.stubGlobal('fetch', fetch);
  const result = workspaceApi('/staff-view');
  await vi.advanceTimersByTimeAsync(1000);
  await expect(result).resolves.toEqual({ name: 'Test workspace' });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('ends automatic retry after a second database failure and leaves writes, AI summaries and unrelated errors alone', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(unavailable(true)));
  vi.stubGlobal('fetch', fetch);
  const failedRead = expect(workspaceApi('/student-view')).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(1000);
  await failedRead;
  expect(fetch).toHaveBeenCalledTimes(2);

  fetch.mockClear();
  await expect(workspaceApi('/temporary', { method: 'PATCH' })).rejects.toMatchObject({ status: 503 });
  await expect(workspaceApi('/conversations/chat?summary=1')).rejects.toMatchObject({ status: 503 });
  fetch.mockResolvedValueOnce(unavailable(false));
  await expect(workspaceApi('/student-view')).rejects.toMatchObject({ status: 503 });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('keeps the support target and view origin on scoped workspace requests', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({ ready: true }));
  vi.stubGlobal('fetch', fetch);
  const scope = { workspaceId: 'workspace + sample', workspaceKey: 'verified-workspace', assistToken: 'fixture-assist' };

  await workspaceApi('/staff-view?section=chats', scope);
  await workspaceApi('/staff-view?section=sources', scope);

  const headers = {
    'x-uni-desk-assist': scope.assistToken,
    'x-uni-desk-workspace': scope.workspaceKey,
    'x-uni-desk-view': expect.stringMatching(/^[0-9a-f-]{36}$/),
  };
  expect(fetch).toHaveBeenNthCalledWith(1, '/api/workspace/staff-view?section=chats&workspace=workspace%20%2B%20sample', expect.objectContaining({ headers }));
  expect(fetch).toHaveBeenNthCalledWith(2, '/api/workspace/staff-view?section=sources&workspace=workspace%20%2B%20sample', expect.objectContaining({ headers }));
  const requests = fetch.mock.calls;
  expect(requests[0][1]?.headers).toEqual(requests[1][1]?.headers);
});

it('invalidates only the rejected workspace session and leaves other errors alone', async () => {
  vi.useFakeTimers();
  const browser = new EventTarget();
  const invalidated = vi.fn();
  browser.addEventListener(workspaceInvalidatedEvent, invalidated);
  vi.stubGlobal('window', browser);
  const unauthorized = () => Response.json({ error: 'Workspace expired' }, { status: 401 });
  const fetch = vi.fn().mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized())
    .mockImplementation(async () => unavailable(true));
  vi.stubGlobal('fetch', fetch);

  await expect(workspaceApi('/student-view', { workspaceKey: 'expired-workspace' })).rejects.toMatchObject({ status: 401 });
  await expect(workspaceApi('/student-view')).rejects.toMatchObject({ status: 401 });
  const unavailableRead = expect(workspaceApi('/student-view', { workspaceKey: 'active-workspace' })).rejects.toMatchObject({ status: 503 });
  await vi.advanceTimersByTimeAsync(1000);
  await unavailableRead;

  expect(invalidated).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: 'expired-workspace' }));
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('keeps a database outage distinct from a verified expired session', async () => {
  vi.useFakeTimers();
  const temporaryFailure = new WorkspaceDatabaseError('temporary', '57P03');
  const verify = vi.fn().mockRejectedValue(temporaryFailure);
  const missing = readVerifiedSession(verify);
  await vi.advanceTimersByTimeAsync(1000);
  await expect(missing).resolves.toBeUndefined();
  expect(verify).toHaveBeenCalledTimes(2);

  verify.mockReset().mockResolvedValue(null);
  await expect(readVerifiedSession(verify)).resolves.toBeNull();
  expect(verify).toHaveBeenCalledTimes(1);
});

it.each([
  ['53300', 'busy'], ['ECONNRESET', 'temporary'], ['40001', 'conflict'],
  ['40P01', 'conflict'], ['08007', 'unconfirmed'], ['28P01', 'unavailable'], ['42P01', 'unavailable'],
])('classifies %s as %s without preserving raw provider text', (code, issue) => {
  const error = classifyWorkspaceDatabaseError(Object.assign(new Error('database connection details'), { code }));
  expect(error).toMatchObject({ issue, code, message: 'Workspace database request failed' });
});
