import { expect, it, vi } from 'vitest';
import { deleteWorkspaceAccount, WorkspaceVectorDeletionError } from '@/lib/workspace/delete-account.mjs';

function workspaceFixture(postgresOnly: boolean) {
  let exists = true;
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT id FROM workspace_auth_user')) return { rows: exists ? [{ id: 'workspace-id' }] : [] };
    if (sql.includes('FROM workspace_temporary_session t')) return { rows: [{ expired: false, postgres_only: postgresOnly }] };
    if (sql.includes('AS verification_links')) {
      return { rows: [{ users: Number(exists), sources: Number(exists && postgresOnly) }] };
    }
    if (sql.startsWith('DELETE FROM workspace_auth_user')) exists = false;
    return { rows: [] };
  });
  const listNamespaces = vi.fn().mockRejectedValue(new Error('Vector endpoint is unavailable'));
  const vectorIndex = { listNamespaces, deleteNamespace: vi.fn() };
  const transaction = async (work: (client: { query: typeof query }) => Promise<unknown>) => work({ query });
  return { vectorIndex, transaction, exists: () => exists };
}

it('ends a temporary workspace with only starter data during a Vector outage', async () => {
  const fixture = workspaceFixture(true);

  const result = await deleteWorkspaceAccount('owner@temporary.invalid', { ...fixture, apply: true, temporaryOnly: true });

  expect(result).toMatchObject({ applied: true, hadVectorNamespace: false });
  expect(fixture.exists()).toBe(false);
  expect(fixture.vectorIndex.listNamespaces).not.toHaveBeenCalled();
});

it('requires Vector verification after an upload even when its source is gone', async () => {
  const fixture = workspaceFixture(false);

  await expect(deleteWorkspaceAccount('owner@temporary.invalid', { ...fixture, apply: true, temporaryOnly: true }))
    .rejects.toBeInstanceOf(WorkspaceVectorDeletionError);

  expect(fixture.exists()).toBe(true);
});

it.each([true, false])('checks a namespace after losing the delete response (%s remains)', async remaining => {
  const fixture = workspaceFixture(false);
  fixture.vectorIndex.listNamespaces.mockReset()
    .mockResolvedValueOnce(['workspace-workspace-id'])
    .mockResolvedValueOnce(remaining ? ['workspace-workspace-id'] : []);
  fixture.vectorIndex.deleteNamespace.mockRejectedValueOnce(new Error('Connection dropped'));

  const result = deleteWorkspaceAccount('owner@temporary.invalid', { ...fixture, apply: true, temporaryOnly: true });
  if (remaining) await expect(result).rejects.toBeInstanceOf(WorkspaceVectorDeletionError);
  else await expect(result).resolves.toMatchObject({ applied: true, hadVectorNamespace: true });
  expect(fixture.exists()).toBe(remaining);
  expect(fixture.vectorIndex.deleteNamespace).toHaveBeenCalledOnce();
  expect(fixture.vectorIndex.listNamespaces).toHaveBeenCalledTimes(2);
});
