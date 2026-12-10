import { send } from '@vercel/queue';
import { UUID_RE } from '@/lib/uuid';
import { workspacePool, workspaceTransaction } from './db';
import { indexCurrentWorkspaceRows } from './sources';
import { vectorJobStorage, type WorkspaceVectorJob } from './vector-job-store';
import { retryableVectorIssue, VectorServiceError, workspaceVectorIndex, workspaceVectorNamespace } from './vector-index.mjs';

const topic = 'workspace-vector-job';
const retryDelays = [30, 120, 600, 900];

class VectorJobRetry extends Error {
  constructor(readonly seconds: number) { super('Vector job is waiting to retry'); }
}

export function vectorJobRetrySeconds(error: unknown) {
  return error instanceof VectorJobRetry ? error.seconds : 60;
}

type StoredJob = WorkspaceVectorJob & { workspaceId: string; attempts: number; retryIn: number };

export async function processWorkspaceVectorJob({ id }: { id: string }) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) return;
  const delay = await workspaceTransaction(async client => {
    // Acquire locks in the same order as account deletion. A job cannot recreate
    // a namespace once the account is removed.
    const owner = await client.query(
      `SELECT 1 FROM workspace_auth_user u JOIN workspace_vector_job j ON j.workspace_id = u.id
       JOIN workspace_temporary_session t ON t.owner_id = u.id
       WHERE j.id = $1 AND t.expires_at > clock_timestamp() FOR KEY SHARE OF u`, [id],
    );
    if (!owner.rowCount) return 0;
    const { rows: [job] } = await client.query<StoredJob>(
      `SELECT workspace_id AS "workspaceId", source_id AS "sourceId", row_ids AS "rowIds", kind, attempts,
         ceil(extract(epoch FROM next_attempt_at - clock_timestamp()))::int AS "retryIn"
       FROM workspace_vector_job WHERE id = $1 AND blocked_issue IS NULL FOR UPDATE SKIP LOCKED`, [id],
    );
    if (!job) return 0;
    if (job.retryIn > 0) return job.retryIn;

    try {
      if (job.kind === 'index') {
        await indexCurrentWorkspaceRows(client, job.workspaceId, job.sourceId, job.rowIds);
      } else {
        const vector = workspaceVectorIndex(2500)?.namespace(workspaceVectorNamespace(job.workspaceId));
        if (!vector) throw new VectorServiceError('configuration');
        await vector.delete(job.kind === 'retire' ? job.rowIds : { filter: `sourceId = '${job.sourceId}'` });
      }
    } catch (error) {
      if (!(error instanceof VectorServiceError)) throw error;
      if (!(error.issue === 'missing' && job.kind !== 'index')) {
        const seconds = Math.min(3600, Math.max(error.retryAfter ?? 0, error.issue === 'capacity' ? 900
          : retryDelays[Math.min(job.attempts, retryDelays.length - 1)]));
        const blocked = retryableVectorIssue(error) ? null : error.issue;
        await client.query(
          `UPDATE workspace_vector_job SET attempts = attempts + 1,
             next_attempt_at = clock_timestamp() + $2 * interval '1 second', blocked_issue = $3 WHERE id = $1`,
          [id, seconds, blocked],
        );
        console.warn('Workspace Vector job failed', { id, kind: job.kind, issue: error.issue, status: error.status, attempt: job.attempts + 1 });
        return blocked ? 0 : seconds;
      }
    }
    await client.query('DELETE FROM workspace_vector_job WHERE id = $1', [id]);
    return 0;
  });
  if (delay) throw new VectorJobRetry(delay);
}

export async function startWorkspaceVectorJobs(ids: string[]) {
  for (const id of ids) {
    try {
      await processWorkspaceVectorJob({ id });
    } catch (error) {
      try { await send(topic, { id }, { delaySeconds: vectorJobRetrySeconds(error), retentionSeconds: 14400 }); }
      catch { console.warn('Workspace Vector retry remains queued in PostgreSQL'); }
    }
  }
}

export async function recoverWorkspaceVectorJobs(workspaceId?: string) {
  const db = workspacePool();
  if (!await vectorJobStorage(db)) return;
  const { rows } = await db.query<{ id: string }>(
    `SELECT j.id FROM workspace_vector_job j
     JOIN workspace_temporary_session t ON t.owner_id = j.workspace_id AND t.expires_at > clock_timestamp()
     WHERE j.blocked_issue IS NULL AND j.next_attempt_at <= now()
       AND ($1::text IS NULL OR j.workspace_id = $1)
     ORDER BY j.next_attempt_at LIMIT 8`, [workspaceId ?? null],
  );
  await startWorkspaceVectorJobs(rows.map(row => row.id));
}
