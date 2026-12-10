import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceLink } from '@/app/(showcase)/workspace-link';
import WorkspaceStartPage from '@/app/workspace/start/page';
import { temporarySession, temporaryToken } from '@/lib/workspace/temporary';
import { workspacePool } from '@/lib/workspace/db';
import { POST as retiredSignIn } from '@/app/api/workspace/auth/[...auth]/route';

vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: vi.fn(), workspaceTransaction: vi.fn() }));
vi.mock('@/lib/workspace/sources', () => ({ storeWorkspaceSource: vi.fn() }));

const query = vi.fn();

beforeEach(() => {
  vi.mocked(workspacePool).mockReturnValue({ query } as unknown as ReturnType<typeof workspacePool>);
  vi.mocked(headers).mockReturnValue(new Headers({ cookie: 'uni_desk_temporary=' + 'a'.repeat(43) }));
  vi.stubEnv('WORKSPACE_DATABASE_URL', 'postgresql://localhost/workspace_fixture');
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it('cannot access a workspace through an identifier or a malformed token', async () => {
  const headers = new Headers({ cookie: 'uni_desk_temporary=known-workspace-id' });
  expect(temporaryToken(headers)).toBeNull();
  expect(await temporarySession(headers)).toBeNull();
  expect(query).not.toHaveBeenCalled();
});

it('looks up only a hash of the browser secret and enforces expiry in the query', async () => {
  const token = 'a'.repeat(43);
  query.mockResolvedValue({ rows: [] });
  expect(await temporarySession(new Headers({ cookie: 'uni_desk_temporary=' + token }))).toBeNull();
  const [sql, args] = query.mock.calls[0];
  expect(args).toEqual([createHash('sha256').update(token).digest('hex')]);
  expect(sql).toContain('s.expires_at > now()');
  expect(args).not.toContain(token);
});

it('retired email endpoints cannot create new permanent accounts', async () => {
  const response = await retiredSignIn();
  expect(response.status).toBe(410);
  expect(query).not.toHaveBeenCalled();
});

it('starts a new workspace from the Guide when the old cookie has expired', async () => {
  query.mockResolvedValue({ rows: [{ expiresAt: new Date(Date.now() - 60_000) }] });

  const link = renderToStaticMarkup(<WorkspaceLink initialStatus={null} />);
  expect(link).toContain('href="/workspace/start?from=guide"');

  const page = renderToStaticMarkup(await WorkspaceStartPage({ searchParams: { from: 'guide' } }));
  expect(page).toContain('Opening your workspace…');
  expect(page).not.toContain('Start a new workspace');
});

it('keeps the expiry notice when an open workspace expires', async () => {
  query.mockResolvedValue({ rows: [{ expiresAt: new Date(Date.now() - 60_000) }] });

  const page = renderToStaticMarkup(await WorkspaceStartPage({ searchParams: { expired: '1' } }));
  expect(page).toContain('Workspace expired');
  expect(page).toContain('Start a new workspace');
});

it('resumes a still-active workspace from the Guide', async () => {
  query.mockResolvedValue({ rows: [{ expiresAt: new Date(Date.now() + 60_000) }] });
  vi.mocked(redirect).mockImplementation(url => { throw new Error(url); });

  await expect(WorkspaceStartPage({ searchParams: { from: 'guide' } })).rejects.toThrow('/workspace');
  expect(redirect).toHaveBeenCalledExactlyOnceWith('/workspace');
});
