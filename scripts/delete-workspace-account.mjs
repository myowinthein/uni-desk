import { workspacePool, workspaceTransaction } from '../lib/workspace/db.ts';
import { deleteWorkspaceAccount, WorkspaceDeletionError } from '../lib/workspace/delete-account.mjs';
import { workspaceVectorIndex } from '../lib/workspace/vector-index.mjs';

const [email, flag, ...extra] = process.argv.slice(2);
if (!email || (flag !== undefined && flag !== '--apply') || extra.length) {
  console.error('Usage: node --experimental-strip-types --env-file=.env.local scripts/delete-workspace-account.mjs <email> [--apply]');
  process.exitCode = 2;
} else if (!process.env.WORKSPACE_DATABASE_URL) {
  console.error('Set WORKSPACE_DATABASE_URL for the intended database.');
  process.exitCode = 2;
} else {
  try {
    const result = await deleteWorkspaceAccount(email, {
      transaction: workspaceTransaction,
      vectorIndex: workspaceVectorIndex(5000),
      apply: flag === '--apply',
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof WorkspaceDeletionError ? error.message : 'The account operation did not complete.');
    process.exitCode = 1;
  } finally {
    await workspacePool().end();
  }
}
