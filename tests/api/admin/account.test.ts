import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';
import { verify } from 'argon2';

const mocks = vi.hoisted(() => ({ query: vi.fn(), transaction: vi.fn(), release: vi.fn(), get: vi.fn(), set: vi.fn(), eval: vi.fn() }));
vi.mock('pg', () => ({ Pool: class {
  query = mocks.query;
  on() {}
  async connect() { return { query: mocks.transaction, release: mocks.release }; }
} }));
vi.mock('@/lib/redis', () => ({ redis: { get: mocks.get, set: mocks.set, eval: mocks.eval }, adminSessionKey: (token: string) => `admin:session:${token}` }));

import { GET, PUT } from '@/app/api/admin/account/route';
import { POST as login } from '@/app/api/admin/login/route';
import { verifyAdminToken } from '@/lib/admin-auth';
import { workspaceReadRetryHeader } from '@/lib/workspace/database-error.mjs';
import { RedisServiceError } from '@/lib/redis-error';

type Account = { id: string; username: string; password_hash: string; sessionVersion: number };
let account: Account;
let pending: Account | undefined;
let sessions: Map<string, unknown>;
const currentPassword = 'existing-password';
const nextPassword = 'a different, long passphrase';
const legacyHash = createHash('sha256').update(currentPassword).digest('hex');

function request(body?: unknown, token = 'current', origin = 'http://localhost') {
  return new NextRequest(`${origin}/api/admin/account`, {
    method: body === undefined ? 'GET' : 'PUT',
    headers: { host: new URL(origin).host, origin, cookie: `admin_token=${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function tokenFrom(response: Response) { return /admin_token=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1]; }

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('WORKSPACE_DATABASE_URL', 'postgresql://fixture.invalid/isolated');
  account = { id: '7e0f87d5-11c4-4f38-b64f-cdd75d12acc1', username: 'admin', password_hash: legacyHash, sessionVersion: 5 };
  pending = undefined;
  sessions = new Map(['current', 'other'].map(token => [`admin:session:${token}`, { adminId: account.id, username: account.username, version: 5 }]));
  mocks.get.mockImplementation(async key => sessions.get(key) ?? null);
  mocks.set.mockImplementation(async (key, value) => { sessions.set(key, value); return 'OK'; });
  mocks.eval.mockResolvedValue(0);
  mocks.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (sql.startsWith('SELECT')) {
      const key = sql.includes('AND id = $1') ? 'id' : 'username';
      return { rows: !values.length || values[0] === account[key] ? [{ ...account }] : [] };
    }
    return { rowCount: 1 };
  });
  mocks.transaction.mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (sql === 'BEGIN') pending = { ...account };
    else if (sql === 'COMMIT') { account = pending!; pending = undefined; }
    else if (sql === 'ROLLBACK') pending = undefined;
    else if (sql.startsWith('SELECT')) return { rows: [{ ...pending! }] };
    else if (sql.startsWith('UPDATE super_admins SET username')) pending = { ...pending!, username: values[0] as string };
    else if (sql.startsWith('UPDATE super_admins SET password_hash')) {
      pending = { ...pending!, password_hash: values[0] as string, sessionVersion: pending!.sessionVersion + 1 };
      return { rows: [{ ...pending }] };
    }
    return { rows: [], rowCount: 1 };
  });
});
afterEach(() => vi.unstubAllEnvs());

describe('admin account maintenance', () => {
  it('exposes only the signed-in username and rejects an unauthenticated read', async () => {
    expect((await GET(request(undefined, 'missing'))).status).toBe(401);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ username: 'admin' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps the admin session intact when PostgreSQL cannot verify the account', async () => {
    mocks.query.mockRejectedValueOnce(Object.assign(new Error('private connection details'), { code: '57P03' }));
    const unavailable = await GET(request());
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get(workspaceReadRetryHeader)).toBe('1');
    expect(unavailable.headers.has('set-cookie')).toBe(false);
    expect(await unavailable.json()).toEqual({ error: 'Could not reach the workspace. Try again shortly.' });
    expect((await GET(request())).status).toBe(200);
  });

  it('returns a service error and retains the cookie when Redis cannot verify the admin session', async () => {
    mocks.get.mockRejectedValueOnce(new RedisServiceError('temporary'));
    const unavailable = await GET(request());
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.has('set-cookie')).toBe(false);
    expect(await unavailable.json()).toMatchObject({ storageIssue: 'temporary' });
    expect(mocks.query).not.toHaveBeenCalled();
    expect((await GET(request())).status).toBe(200);
  });

  it.each(['sessions', 'username'])('rejects a cross-origin %s action before accessing the account', async action => {
    const req = request({ action, username: 'new-admin' });
    req.headers.set('origin', 'https://attacker.invalid');
    expect((await PUT(req)).status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each(['sessions', 'username'])('requires an active admin session for the %s action', async action => {
    expect((await PUT(request({ action, username: 'new-admin' }, 'missing'))).status).toBe(401);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([{ action: ['username'] }, { action: { name: 'sessions' } }])('rejects non-string account actions', async body => {
    const response = await PUT(request({ ...body, currentPassword, username: 'new-admin' }));
    expect(response.status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it.each([
    { currentPassword: undefined, status: 400 },
    { currentPassword: 'wrong-password', status: 403 },
  ])('rejects a password change with status $status when the current password is missing or incorrect', async ({ currentPassword, status }) => {
    const original = { ...account };
    const response = await PUT(request({ action: 'password', currentPassword, newPassword: nextPassword, confirmPassword: nextPassword }));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ field: 'currentPassword' });
    expect(account).toEqual(original);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('changes the username without replacing or revoking existing sessions', async () => {
    const original = { ...account };
    const response = await PUT(request({ action: 'username', username: ' new-admin ' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, username: 'new-admin' });
    expect(account).toEqual({ ...original, username: 'new-admin' });
    for (const token of ['current', 'other']) {
      const accountResponse = await GET(request(undefined, token));
      expect(accountResponse.status).toBe(200);
      expect(await accountResponse.json()).toEqual({ username: 'new-admin' });
    }
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('stores a new Argon2id password and rejects the old password and old sessions', async () => {
    const response = await PUT(request({ action: 'password', currentPassword, newPassword: nextPassword, confirmPassword: nextPassword }));
    expect(response.status).toBe(200);
    expect(account.password_hash).toMatch(/^\$argon2id\$/);
    expect(await verify(account.password_hash, nextPassword)).toBe(true);
    expect(await verifyAdminToken(request(undefined, 'current'))).toBe(false);
    expect(await verifyAdminToken(request(undefined, 'other'))).toBe(false);
    expect(await verifyAdminToken(request(undefined, tokenFrom(response)))).toBe(true);
    expect(response.headers.get('set-cookie')).toMatch(/max-age=86400/i);
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    const signIn = (password: string) => login(new NextRequest('http://localhost/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }),
    }));
    expect((await signIn(currentPassword)).status).toBe(401);
    expect((await signIn(nextPassword)).status).toBe(200);
  });

  it.each(['PasswordPassword', 'password'.padEnd(15), ' '.repeat(15)])('rejects known weak new passwords that meet the length requirement', async newPassword => {
    const response = await PUT(request({ action: 'password', currentPassword, newPassword, confirmPassword: newPassword }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ field: 'newPassword', error: expect.stringContaining('unique passphrase') });
    expect(account.password_hash).toBe(legacyHash);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('signs out other sessions and keeps the requester signed in with unchanged credentials', async () => {
    const response = await PUT(request({ action: 'sessions' }));
    expect(response.status).toBe(200);
    expect(account.username).toBe('admin');
    expect(account.password_hash).toBe(legacyHash);
    expect(await verifyAdminToken(request(undefined, 'other'))).toBe(false);
    expect(await verifyAdminToken(request(undefined, 'current'))).toBe(false);
    expect(await verifyAdminToken(request(undefined, tokenFrom(response)))).toBe(true);
  });

  it('rolls back account changes if Redis cannot save the replacement session', async () => {
    const original = { ...account };
    mocks.set.mockRejectedValue(new Error('Redis unavailable'));
    const response = await PUT(request({ action: 'password', currentPassword, newPassword: nextPassword, confirmPassword: nextPassword }));
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(account).toEqual(original);
    expect(mocks.transaction).toHaveBeenCalledWith('ROLLBACK');
    expect(await verifyAdminToken(request())).toBe(true);
  });

  it.each([
    { action: 'username', username: '   ', field: 'username' },
    { action: 'password', newPassword: 'short', confirmPassword: 'short', field: 'newPassword' },
    { action: 'password', newPassword: 'a'.repeat(129), confirmPassword: 'a'.repeat(129), field: 'newPassword' },
    { action: 'password', newPassword: nextPassword, confirmPassword: 'does not match', field: 'confirmPassword' },
  ])('rejects invalid $field before changing the account', async ({ field, ...body }) => {
    const response = await PUT(request({ ...body, currentPassword }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ field });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it.each(['sessions', 'username'])('rejects a %s request revoked before the locked update', async action => {
    const transaction = mocks.transaction.getMockImplementation()!;
    mocks.transaction.mockImplementation(async (sql: string, values?: unknown[]) => sql.startsWith('SELECT')
      ? { rows: [{ ...account, sessionVersion: 6 }] } : transaction(sql, values));
    const response = await PUT(request({ action, username: 'new-admin' }));
    expect(response.status).toBe(401);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(account.sessionVersion).toBe(5);
  });
});
