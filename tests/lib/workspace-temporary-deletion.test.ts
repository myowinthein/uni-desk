import { beforeEach, expect, it, vi } from 'vitest';
import { cleanupTemporaryWorkspaces, deleteTemporaryWorkspace } from '@/lib/workspace/temporary';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  transaction: vi.fn(),
  index: vi.fn(),
  remove: vi.fn(),
  pdf: vi.fn(),
  spreadsheet: vi.fn(),
  website: vi.fn(),
}));

vi.mock('@/lib/workspace/db', () => ({
  workspacePool: () => ({ query: mocks.query }),
  workspaceTransaction: mocks.transaction,
}));
vi.mock('@/lib/workspace/delete-account.mjs', () => ({ deleteWorkspaceAccount: mocks.remove }));
vi.mock('@/lib/workspace/vector-index.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/vector-index.mjs')>(),
  workspaceVectorIndex: mocks.index,
}));
vi.mock('@/lib/workspace/pdf-budget', () => ({ clearWorkspacePdfBudget: mocks.pdf }));
vi.mock('@/lib/workspace/spreadsheet-budget', () => ({ clearWorkspaceSpreadsheetBudget: mocks.spreadsheet }));
vi.mock('@/lib/website-import-state', () => ({ clearWorkspaceWebsiteImport: mocks.website }));

const vectorIndex = {};
const applied = { applied: true };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.index.mockReturnValue(vectorIndex);
});

it('clears import budgets only after a manual temporary-workspace deletion applies', async () => {
  const email = 'manual@temporary.invalid';
  let finish!: (result: typeof applied) => void;
  mocks.remove.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));

  const deletion = deleteTemporaryWorkspace(email);

  expect(mocks.index).toHaveBeenCalledExactlyOnceWith(5000);
  expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(email, {
    transaction: mocks.transaction, vectorIndex, apply: true, temporaryOnly: true,
  });
  expect(mocks.pdf).not.toHaveBeenCalled();
  expect(mocks.spreadsheet).not.toHaveBeenCalled();
  expect(mocks.website).not.toHaveBeenCalled();

  finish(applied);
  await expect(deletion).resolves.toBe(applied);
  expect(mocks.pdf).toHaveBeenCalledExactlyOnceWith(email);
  expect(mocks.spreadsheet).toHaveBeenCalledExactlyOnceWith('manual');
  expect(mocks.website).toHaveBeenCalledExactlyOnceWith('manual');
});

it('rechecks expiry and counts applied and failed deletions separately during cleanup', async () => {
  const emails = ['extended@temporary.invalid', 'expired@temporary.invalid', 'unavailable@temporary.invalid'];
  mocks.query.mockResolvedValue({ rows: emails.map(email => ({ email })) });
  mocks.remove.mockResolvedValueOnce({ applied: false }).mockResolvedValueOnce(applied)
    .mockRejectedValueOnce(new Error('Synthetic Vector verification failure'));
  mocks.spreadsheet.mockRejectedValueOnce(new Error('Synthetic budget storage failure'));

  await expect(cleanupTemporaryWorkspaces(3)).resolves.toEqual({ removed: 1, failed: 1, more: true });

  expect(mocks.query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('s.expires_at <= now()'), [3]);
  expect(mocks.remove.mock.calls).toEqual(emails.map(email => [email, {
    transaction: mocks.transaction, vectorIndex, apply: true, expiredOnly: true,
  }]));
  expect(mocks.pdf).toHaveBeenCalledExactlyOnceWith('expired@temporary.invalid');
  expect(mocks.spreadsheet).toHaveBeenCalledExactlyOnceWith('expired');
  expect(mocks.website).toHaveBeenCalledExactlyOnceWith('expired');
});
