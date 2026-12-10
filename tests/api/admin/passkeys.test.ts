import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'node:crypto';

const mocks = vi.hoisted(() => ({
  query: vi.fn(), get: vi.fn(), getdel: vi.fn(), set: vi.fn(),
  options: vi.fn(), verify: vi.fn(),
}));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: mocks.query }) }));
vi.mock('@/lib/redis', () => ({ redis: { get: mocks.get, getdel: mocks.getdel, set: mocks.set }, adminSessionKey: (id: string) => `admin:session:${id}` }));
vi.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: mocks.options, verifyAuthenticationResponse: mocks.verify,
  generateRegistrationOptions: vi.fn(), verifyRegistrationResponse: vi.fn(),
}));
import { POST } from '@/app/api/admin/passkeys/route';
import { RedisServiceError } from '@/lib/redis-error';

const admin = { id: '7e0f87d5-11c4-4f38-b64f-cdd75d12acc1', username: 'admin', sessionVersion: 0 };
const legacyHandle = Buffer.from(createHash('sha256').update(JSON.stringify(['https://example.com', 'admin'])).digest('hex'), 'hex').toString('base64url');
const credential = { id: 'existing-passkey', publicKey: 'AQID', counter: 2, transports: ['internal'], userHandle: legacyHandle };

function request(body: unknown, origin = 'https://example.com', cookie = `uni_desk_passkey=${'a'.repeat(64)}`, requestOrigin = origin) {
  return new NextRequest(`${origin}/api/admin/passkeys`, {
    method: 'POST', headers: { host: new URL(origin).host, origin: requestOrigin, cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}
function signIn(userHandle = legacyHandle) {
  return { action: 'sign-in', response: { id: 'existing-passkey', response: { userHandle } } };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ADMIN_PASSKEY_ORIGIN', 'https://example.com');
  mocks.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM super_admins')) return { rows: [admin], rowCount: 1 };
    if (sql.includes('SELECT')) return { rows: [credential] };
    return { rowCount: 1 };
  });
  mocks.getdel.mockResolvedValue({ value: 'one-time-challenge', ceremony: 'sign-in' });
  mocks.verify.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 3 } });
});

afterEach(() => vi.unstubAllEnvs());

describe('database-backed admin passkeys', () => {
  it('accepts a migrated credential with its original user handle and keeps the session lifetime', async () => {
    const response = await POST(request(signIn()));
    expect(response.status).toBe(200);
    expect(mocks.verify).toHaveBeenCalledWith(expect.objectContaining({
      expectedChallenge: 'one-time-challenge', expectedOrigin: 'https://example.com', expectedRPID: 'example.com', requireUserVerification: true,
    }));
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('AND counter = $5'), [3, credential.id, admin.id, 'https://example.com', 2]);
    expect(mocks.set).toHaveBeenCalledWith(expect.stringContaining('admin:session:'), { adminId: admin.id, username: 'admin', version: 0 }, { ex: 86400 });
    expect(response.headers.get('set-cookie')).toContain('Secure');
  });

  it('rejects a credential with a different user handle before invoking WebAuthn verification', async () => {
    const response = await POST(request(signIn('another-account')));
    expect(response.status).toBe(401);
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('rejects a replayed challenge without issuing a session', async () => {
    mocks.getdel.mockResolvedValue(null);
    expect((await POST(request(signIn()))).status).toBe(400);
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('requests a fresh challenge after an uncertain Redis consume', async () => {
    mocks.getdel.mockRejectedValueOnce(new RedisServiceError('temporary', true));
    const response = await POST(request(signIn()));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('Start again') });
    expect(mocks.getdel).toHaveBeenCalledOnce();
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('rejects an unverified assertion without advancing the saved counter', async () => {
    mocks.verify.mockResolvedValue({ verified: false });
    expect((await POST(request(signIn()))).status).toBe(401);
    expect(mocks.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE'))).toBe(false);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('rejects a concurrent counter change or account deactivation without issuing a session', async () => {
    mocks.query.mockImplementation(async (sql: string) => sql.startsWith('UPDATE')
      ? { rowCount: 0 } : { rows: sql.includes('FROM super_admins') ? [admin] : [credential] });
    expect((await POST(request(signIn()))).status).toBe(409);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('rejects an unsupported host before reading the account or stored credentials', async () => {
    expect((await POST(request(signIn(), 'https://other.example.com'))).status).toBe(503);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it('requires an authenticated admin session before removing a passkey', async () => {
    const response = await POST(request({ action: 'remove', id: credential.id }));
    expect(response.status).toBe(401);
    expect(mocks.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
  });

  it('removes a passkey with the same-origin admin session and keeps password verification for enrollment', async () => {
    mocks.get.mockResolvedValue({ username: admin.username, adminId: admin.id, version: admin.sessionVersion });
    const cookie = 'admin_token=fixture';
    const origin = 'https://example.com';
    const remove = { action: 'remove', id: credential.id };

    expect((await POST(request(remove, origin, cookie, 'https://outside.example'))).status).toBe(403);
    expect(mocks.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);

    const result = await POST(request(remove, origin, cookie));
    expect(result.status).toBe(200);
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM super_admin_passkeys'), [admin.id, origin, credential.id]);

    const enrollment = await POST(request({ action: 'register-options' }, origin, cookie));
    expect(enrollment.status).toBe(403);
    expect(await enrollment.json()).toMatchObject({ field: 'password' });
  });
});
