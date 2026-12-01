import { createHash } from 'node:crypto';
import { workspaceVectorNamespace } from './vector-index.mjs';

export class WorkspaceDeletionError extends Error {}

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
    throw new WorkspaceDeletionError('Could not verify the account namespace in Upstash Vector.');
  }
}

export async function deleteWorkspaceAccount(address, { transaction, vectorIndex, apply = false, expiredOnly = false }) {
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
    if (expiredOnly && ownerId) {
      const expired = await client.query(
        'SELECT 1 FROM workspace_temporary_session WHERE owner_id = $1 AND expires_at <= now()', [ownerId],
      );
      if (!expired.rowCount) return { applied: false };
    }
    const counts = await accountCounts(client, email, ownerId, addressHash);
    const namespace = ownerId === null ? null : workspaceVectorNamespace(ownerId);
    if (namespace && !vectorIndex) throw new WorkspaceDeletionError('Configure the Upstash Vector index before deleting an account.');
    const hadVectorNamespace = namespace ? await namespaceExists(vectorIndex, namespace) : false;
    if (!apply) return { applied: false, counts, hadVectorNamespace };

    if (hadVectorNamespace) {
      try {
        await vectorIndex.deleteNamespace(namespace);
      } catch {
        throw new WorkspaceDeletionError('Upstash Vector did not confirm account namespace deletion.');
      }
      if (await namespaceExists(vectorIndex, namespace)) {
        throw new WorkspaceDeletionError('The account namespace is still present in Upstash Vector.');
      }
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
