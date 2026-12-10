import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { DELETE as stopAssist, POST as startAssist } from '@/app/api/admin/workspace-assist/route';
import { PUT as saveProfile } from '@/app/api/workspace/profile/route';
import { DELETE as end, GET as status, PATCH as extend, POST as start } from '@/app/api/workspace/temporary/route';

const backend = vi.hoisted(() => ({
  query: vi.fn(), verifyAdmin: vi.fn(), publish: vi.fn(), saveProfile: vi.fn(), saveStudent: vi.fn(),
  demoSession: vi.fn(), demoStatus: vi.fn(), extendSupported: vi.fn(), endSupported: vi.fn(),
  extendDemo: vi.fn(), endDemo: vi.fn(), grants: new Map<string, string>(),
}));

vi.mock('@/lib/admin-auth', () => ({
  verifyAdminToken: backend.verifyAdmin, adminSessionAccount: async () => ({ username: 'fixture-admin' }),
}));
vi.mock('@/lib/redis', () => ({
  adminSessionKey: (token: string) => `test-session:${token}`,
  redis: {
    get: async (key: string) => backend.grants.get(key),
    set: async (key: string, value: string) => backend.grants.set(key, value),
    del: async (key: string) => backend.grants.delete(key),
  },
}));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: backend.query }) }));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: backend.publish, workspaceEventOrigin: () => undefined }));
vi.mock('@/lib/workspace/data', () => ({ saveWorkspaceProfile: backend.saveProfile }));
vi.mock('@/lib/workspace/students', () => ({ saveWorkspaceStudent: backend.saveStudent }));
vi.mock('@/lib/workspace/temporary', () => ({
  TEMPORARY_COOKIE: 'demo_fixture', temporarySession: backend.demoSession, temporaryWorkspaceStatus: backend.demoStatus,
  extendSupportedWorkspace: backend.extendSupported, deleteSupportedWorkspace: backend.endSupported,
  extendTemporaryWorkspace: backend.extendDemo, deleteTemporaryWorkspace: backend.endDemo,
}));

const target = '550e8400-e29b-41d4-a716-446655440000';
const other = '6c498929-a3e3-4a61-850c-50bb31ec6119';
const expiresAt = new Date(Date.now() + 60 * 60_000);
const temporary = '/api/workspace/temporary';
const profile = '/api/workspace/profile';
const assist = '/api/admin/workspace-assist';

function request(path: string, method: string, options: {
  target?: string | null; token?: string; admin?: string; origin?: string; body?: object;
} = {}) {
  const url = new URL(path, 'https://uni-desk.test');
  const workspace = options.target === undefined ? target : options.target;
  if (workspace !== null) url.searchParams.set('workspace', workspace);
  const headers = new Headers({ host: url.host, origin: options.origin ?? url.origin });
  headers.set('cookie', `admin_token=${options.admin ?? 'admin-one'}; demo_fixture=unrelated-demo`);
  if (options.token) headers.set('x-uni-desk-assist', options.token);
  return new NextRequest(url, { method, headers, body: options.body && JSON.stringify(options.body) });
}

async function grant() {
  const response = await startAssist(request(assist, 'POST'));
  expect(response.status).toBe(200);
  const { token } = await response.json();
  return token as string;
}

beforeEach(() => {
  vi.resetAllMocks();
  backend.grants.clear();
  backend.verifyAdmin.mockImplementation(async (req: NextRequest) => req.cookies.get('admin_token')?.value !== 'signed-out');
  backend.query.mockResolvedValue({ rows: [{ expiresAt }] });
  backend.extendSupported.mockResolvedValue({ ownerId: target, expiresAt, maxExpiresAt: expiresAt });
});

it('enforces the assist grant on organization and lifetime changes', async () => {
  expect((await saveProfile(request(profile, 'PUT', { body: { displayName: 'Sample Advising' } }))).status).toBe(403);
  expect((await extend(request(temporary, 'PATCH'))).status).toBe(403);
  expect((await end(request(temporary, 'DELETE'))).status).toBe(403);

  const token = await grant();
  expect((await end(request(temporary, 'DELETE', { token, target: other }))).status).toBe(403);
  expect((await end(request(temporary, 'DELETE', { token, admin: 'admin-two' }))).status).toBe(403);
  expect((await end(request(temporary, 'DELETE', { token, admin: 'signed-out' }))).status).toBe(404);
  expect((await end(request(temporary, 'DELETE', { token, origin: 'https://outside.test' }))).status).toBe(403);
  expect(backend.saveProfile).not.toHaveBeenCalled();
  expect(backend.extendSupported).not.toHaveBeenCalled();
  expect(backend.endSupported).not.toHaveBeenCalled();

  expect((await stopAssist(request(assist, 'DELETE'))).status).toBe(200);
  expect((await end(request(temporary, 'DELETE', { token }))).status).toBe(403);
  expect(backend.endSupported).not.toHaveBeenCalled();
});

it('applies supported changes to the selected workspace without using the demo session', async () => {
  const token = await grant();
  const details = await saveProfile(request(profile, 'PUT', { token, body: { displayName: 'Sample Advising' } }));
  expect(await details.json()).toEqual({ displayName: 'Sample Advising' });
  expect(backend.saveProfile).toHaveBeenCalledWith(target, 'Sample Advising');

  const student = await saveProfile(request(profile, 'PUT', { token, body: { studentName: 'Alex' } }));
  expect(student.status).toBe(403);
  expect(backend.saveStudent).not.toHaveBeenCalled();

  const extension = await extend(request(temporary, 'PATCH', { token }));
  expect(extension.status).toBe(200);
  expect(await extension.json()).toMatchObject({ expiresAt: expiresAt.toISOString() });
  expect(backend.extendSupported).toHaveBeenCalledWith(target);
  expect(backend.publish).toHaveBeenCalledWith(target, expect.objectContaining({ kind: 'lifetime' }));

  const removal = await end(request(temporary, 'DELETE', { token }));
  expect(await removal.json()).toEqual({ removed: true });
  expect(removal.headers.has('set-cookie')).toBe(false);
  expect(backend.endSupported).toHaveBeenCalledWith(target);
  expect(backend.publish).toHaveBeenCalledWith(target, expect.objectContaining({ kind: 'ended' }));
  expect(backend.demoSession).not.toHaveBeenCalled();
  expect(backend.extendDemo).not.toHaveBeenCalled();
  expect(backend.endDemo).not.toHaveBeenCalled();
});

it('keeps demo creation and status separate from support and preserves normal demo ending', async () => {
  expect((await status(request(temporary, 'GET'))).status).toBe(403);
  expect((await start(request(temporary, 'POST'))).status).toBe(403);
  expect(backend.demoStatus).not.toHaveBeenCalled();
  expect(backend.demoSession).not.toHaveBeenCalled();

  backend.demoSession.mockResolvedValue({ id: other, email: 'demo@uni-desk.test' });
  const removal = await end(request(temporary, 'DELETE', { target: null }));
  expect(await removal.json()).toEqual({ removed: true });
  expect(removal.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(backend.endDemo).toHaveBeenCalledWith('demo@uni-desk.test');
  expect(backend.endSupported).not.toHaveBeenCalled();
});

it('returns the confirmed expiry on retry without publishing a second extension', async () => {
  const token = await grant();
  const expectedExpiry = new Date(expiresAt.getTime() - 60 * 60_000).toISOString();
  backend.extendSupported.mockResolvedValue({ ownerId: target, expiresAt, maxExpiresAt: expiresAt, alreadyExtended: true });
  const response = await extend(request(temporary, 'PATCH', { token, body: { expectedExpiry } }));
  expect(response.status).toBe(200);
  expect(backend.extendSupported).toHaveBeenCalledWith(target, expectedExpiry);
  expect(await response.json()).toMatchObject({ expiresAt: expiresAt.toISOString(), alreadyExtended: true });
  expect(backend.publish).not.toHaveBeenCalled();
});
