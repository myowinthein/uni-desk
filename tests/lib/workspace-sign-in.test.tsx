import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { temporarySession, temporaryToken } from '@/lib/workspace/temporary';
import { workspacePool } from '@/lib/workspace/db';
import { POST as retiredSignIn } from '@/app/api/workspace/auth/[...auth]/route';

vi.mock('@/lib/workspace/db', () => ({ workspacePool: vi.fn(), workspaceTransaction: vi.fn() }));
vi.mock('@/lib/workspace/sources', () => ({ storeWorkspaceSource: vi.fn() }));

const query = vi.fn();

beforeEach(() => {
  vi.mocked(workspacePool).mockReturnValue({ query } as unknown as ReturnType<typeof workspacePool>);
});

afterEach(() => { vi.resetAllMocks(); });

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
