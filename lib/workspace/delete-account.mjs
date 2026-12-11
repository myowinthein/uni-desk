import { createHash } from 'node:crypto';
import { deleteWorkspaceAnswerCache } from './answer-cache-storage.mjs';
import { workspaceVectorNamespace } from './vector-index.mjs';

export class WorkspaceDeletionError extends Error {}
export class WorkspaceVectorDeletionError extends WorkspaceDeletionError {}

// Better Auth stores magic-link recipients in JSON and can also use an email identifier.
const verificationForEmail = `lower(identifier) = $1 OR
  CASE WHEN value IS JSON OBJECT THEN lower(value::jsonb ->> 'email') = $1 ELSE false END`;

async function accountCounts(client, email, ownerId, addressHash) {
  const { rows: [counts] } = await client.query(
    `SELECT
      (SELECT count(*)::int FROM workspace_auth_user WHERE lower(email) = $1) AS users,
      (SELECT count(*)::int FROM workspace_auth_account WHERE "userId" = $2) AS accounts,
      (SELECT count(*)::int FROM workspace_auth_session WHERE "userId" = $2) AS sessions,
      (SELECT count(*)::int FROM workspace_profile WHERE owner_id = $2) AS profiles,
      (SELECT count(*)::int FROM workspace_conversation WHERE workspace_id = $2) AS conversations,
      (SELECT count(*)::int FROM workspace_message WHERE workspace_id = $2) AS messages,
      (SELECT count(*)::int FROM workspace_source WHERE workspace_id = $2) AS sources,
      (SELECT count(*)::int FROM workspace_source_row WHERE workspace_id = $2) AS source_rows,
      (SELECT count(*)::int FROM workspace_activity WHERE workspace_id = $2) AS activity,
      (SELECT count(*)::int FROM workspace_auth_verification WHERE ${verificationForEmail}) AS verification_links,
      (SELECT count(*)::int FROM workspace_mail_limit WHERE address_hash = $3) AS email_rate_limits`,
    [email, ownerId, addressHash],
  );
  return counts;
}

async function namespaceExists(index, namespace) {
  try {
    const namespaces = await index.listNamespaces();
    if (!Array.isArray(namespaces)) throw new TypeError('Expected a namespace list');
    return namespaces.includes(namespace);
  } catch {
    throw new WorkspaceVectorDeletionError('Could not verify the account namespace in Upstash Vector.');
  }
}

export async function deleteWorkspaceAccount(address, { transaction, vectorIndex, apply = false, temporaryOnly = false, expiredOnly = false }) {
  const email = address.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new WorkspaceDeletionError('Provide one valid account email address.');
  }
  const addressHash = createHash('sha256').update(email).digest('hex');

  return transaction(async (client) => {
    const { rows: owners } = await client.query(
      `SELECT id FROM workspace_auth_user WHERE lower(email) = $1${apply ? ' FOR UPDATE' : ''}`,
      [email],
    );
    if (owners.length > 1) throw new WorkspaceDeletionError('More than one account matches this email.');
    const ownerId = owners[0]?.id ?? null;
    // Source uploads record durable activity before indexing can acquire the owner lock.
    // Starter rows and other activity do not create a namespace for a temporary workspace.
    const requiresTemporary = temporaryOnly || expiredOnly;
    const temporary = ownerId !== null ? (await client.query(
      `SELECT t.expires_at <= now() AS expired,
         to_jsonb(t)->'answer_cache_used' = 'true'::jsonb AS answer_cache_used,
         NOT EXISTS (SELECT 1 FROM workspace_activity WHERE workspace_id = t.owner_id AND kind = 'upload') AS postgres_only
       FROM workspace_temporary_session t WHERE t.owner_id = $1`,
      [ownerId],
    )).rows[0] : undefined;
    if (requiresTemporary && ownerId !== null && (!temporary || (expiredOnly && !temporary.expired))) {
      return { applied: false };
    }

    const counts = await accountCounts(client, email, ownerId, addressHash);
    const namespace = ownerId !== null && (!requiresTemporary || !temporary?.postgres_only) ? workspaceVectorNamespace(ownerId) : null;
    if (namespace && !vectorIndex) throw new WorkspaceVectorDeletionError('Configure the Upstash Vector index before deleting an account.');
    const hadVectorNamespace = namespace ? await namespaceExists(vectorIndex, namespace) : false;
    if (!apply) return { applied: false, counts, hadVectorNamespace };

    if (hadVectorNamespace) {
      // A lost response can leave the namespace already removed.
      await vectorIndex.deleteNamespace(namespace).catch(() => {});
      if (await namespaceExists(vectorIndex, namespace)) {
        throw new WorkspaceVectorDeletionError('The account namespace is still present in Upstash Vector.');
      }
    }
    if (temporary?.answer_cache_used) {
      try { await deleteWorkspaceAnswerCache(ownerId, vectorIndex); }
      catch { throw new WorkspaceDeletionError('Could not verify removal of the workspace answer cache.'); }
    }
    await client.query(`DELETE FROM workspace_auth_verification WHERE ${verificationForEmail}`, [email]);
    await client.query('DELETE FROM workspace_mail_limit WHERE address_hash = $1', [addressHash]);
    // The schema cascades this delete to sessions, data, and activity owned by the user.
    if (ownerId !== null) await client.query('DELETE FROM workspace_auth_user WHERE id = $1', [ownerId]);

    const remaining = await accountCounts(client, email, ownerId, addressHash);
    if (Object.values(remaining).some(count => count !== 0)) {
      throw new WorkspaceDeletionError('Account records remain. The PostgreSQL delete was rolled back.');
    }
    return { applied: true, counts, hadVectorNamespace };
  });
}
