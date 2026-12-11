import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createDemoOrganizationName, createDemoStudent } from '@/lib/demo-profile';
import { workspaceAnalyticsSchema } from './analytics-schema';
import { workspacePool, workspaceTransaction } from './db';
import { activeWorkspaceDirectory } from './metrics';
import { readWorkspaceStarterQuestions, readWorkspaceStarterSources, storeWorkspaceStarterSources } from './starter-source';
import { deleteWorkspaceAccount } from './delete-account.mjs';
import { workspaceVectorIndex } from './vector-index.mjs';
import { clearWorkspaceSpreadsheetBudget } from './spreadsheet-budget';
import { clearWorkspacePdfBudget } from './pdf-budget';
import { clearWorkspaceWebsiteImport } from '@/lib/website-import-state';
import { UNTITLED_CHAT } from '@/lib/chat-title';
import { PRIMARY_STUDENT_ID, WORKSPACE_MAX_STUDENTS, type StudentWorkspaceSeed, type WorkspaceConversation } from './contracts';
import { studentWorkspaceLifetime } from './student-defaults';

export const TEMPORARY_COOKIE = 'uni_desk_temporary';
export const TEMPORARY_MAX_SECONDS = 4 * 60 * 60;

export function temporaryToken(headers: Headers) {
  const token = (headers.get('cookie') ?? '').split(';').map(value => value.trim())
    .find(value => value.startsWith(`${TEMPORARY_COOKIE}=`))?.slice(TEMPORARY_COOKIE.length + 1);
  return token && /^[\w-]{43}$/.test(token) ? token : null;
}

function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function temporarySession(headers: Headers, includeExpired = false) {
  const token = temporaryToken(headers);
  if (!token) return null;
  const { rows: [session] } = await workspacePool().query<{
    id: string; email: string; expiresAt: Date; maxExpiresAt: Date;
  }>(
    `SELECT s.owner_id AS id, u.email, s.expires_at AS "expiresAt", s.max_expires_at AS "maxExpiresAt"
     FROM workspace_temporary_session s JOIN workspace_auth_user u ON u.id = s.owner_id
     WHERE s.token_hash = $1 ${includeExpired ? '' : 'AND s.expires_at > now()'}`,
    [hash(token)],
  );
  return session ?? null;
}

export async function temporaryWorkspaceStatus(headers: Headers) {
  const session = process.env.WORKSPACE_DATABASE_URL ? await temporarySession(headers) : null;
  return session ? { workspaceKey: session.id, lifetime: studentWorkspaceLifetime(session) } : null;
}

export async function createTemporaryWorkspace() {
  const token = randomBytes(32).toString('base64url');
  const ownerId = randomUUID();
  const student = { id: PRIMARY_STUDENT_ID, ...createDemoStudent() };
  const starterSources = await readWorkspaceStarterSources();
  const seed = await workspaceTransaction(async (client): Promise<StudentWorkspaceSeed> => {
    // The older account schema requires a name. The profile owns the organization name.
    await client.query(
      `INSERT INTO workspace_auth_user
       SELECT account.* FROM jsonb_populate_record(NULL::workspace_auth_user, jsonb_build_object(
         'id', $1::text, 'name', $1::text, 'email', $2::text, 'emailVerified', false,
         'createdAt', now(), 'updatedAt', now()
       )) AS account`,
      [ownerId, `${ownerId}@temporary.invalid`],
    );
    const { rows: [lifetime] } = await client.query<{ expiresAt: Date; maxExpiresAt: Date; additionalStudents: boolean }>(
      `INSERT INTO workspace_temporary_session (owner_id, token_hash) VALUES ($1, $2)
       RETURNING expires_at AS "expiresAt", max_expires_at AS "maxExpiresAt",
         to_regclass('workspace_additional_student') IS NOT NULL AS "additionalStudents"`, [ownerId, hash(token)],
    );
    // Wait for any concurrent allocation before reading the active names.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('uni-desk'), hashtext('workspace-organization-names'))");
    const active = await activeWorkspaceDirectory(client);
    const organizationName = createDemoOrganizationName(ownerId, active.map(({ name }) => name));
    await client.query(
      'INSERT INTO workspace_profile (owner_id, display_name, student_name, student_program) VALUES ($1, $2, $3, $4)',
      [ownerId, organizationName, student.name, student.program],
    );
    await storeWorkspaceStarterSources(client, ownerId, starterSources);
    const { rows: [initial] } = await client.query<{ id: string; updatedAt: Date }>(
      `INSERT INTO workspace_conversation (id, workspace_id, title) VALUES ($1, $2, $3)
       RETURNING id, updated_at AS "updatedAt"`, [randomUUID(), ownerId, UNTITLED_CHAT],
    );
    const conversation: WorkspaceConversation = { id: initial.id, updatedAt: initial.updatedAt.toISOString(),
      studentId: student.id, title: UNTITLED_CHAT, mode: 'ai', revision: 0, messageCount: 0, hasStudentMessage: false };
    return {
      workspaceKey: ownerId, studentId: student.id, lifetime: studentWorkspaceLifetime(lifetime),
      roster: { profile: { email: '', displayName: organizationName }, student, students: [student],
        studentLimit: lifetime.additionalStudents ? WORKSPACE_MAX_STUDENTS : 1 },
      chat: { conversations: [conversation], thread: { conversation, messages: [] },
        prompts: await readWorkspaceStarterQuestions(client, ownerId) },
    };
  });
  return { token, seed };
}

type WorkspaceExtension = { ownerId: string; expiresAt: Date; maxExpiresAt: Date; startedAt: Date; extensionTimes: Date[] | null };

async function extendWorkspace(tokenHash: string | null, expectedOwner: string | null, expectedExpiry?: string) {
  const pool = workspacePool();
  const { available } = await workspaceAnalyticsSchema(pool);
  const scope = `(token_hash = $1 OR ($1::text IS NULL AND owner_id = $2))
    AND ($2::text IS NULL OR owner_id = $2) AND expires_at > now()`;
  const fields = `owner_id AS "ownerId", expires_at AS "expiresAt", max_expires_at AS "maxExpiresAt",
    created_at AS "startedAt", ${available ? 't.extended_at' : 'NULL'} AS "extensionTimes"`;
  const { rows: [session] } = await pool.query<WorkspaceExtension>(
    `UPDATE workspace_temporary_session t
     SET expires_at = LEAST(expires_at + interval '1 hour', max_expires_at)${available ? ', extended_at = array_append(extended_at, clock_timestamp())' : ''}
     WHERE ${scope} AND expires_at < max_expires_at
       AND ($3::timestamptz IS NULL OR date_trunc('milliseconds', expires_at) = $3)
     RETURNING ${fields}`,
    [tokenHash, expectedOwner, expectedExpiry ?? null],
  );
  if (session) return { ...session, alreadyExtended: false };
  if (!expectedExpiry) return null;
  // Use a new statement so a concurrent extension is visible after the UPDATE releases its lock.
  const { rows: [latest] } = await pool.query<WorkspaceExtension>(
    `SELECT ${fields} FROM workspace_temporary_session t
     WHERE ${scope} AND date_trunc('milliseconds', expires_at) > $3::timestamptz`,
    [tokenHash, expectedOwner, expectedExpiry],
  );
  return latest ? { ...latest, alreadyExtended: true } : null;
}

export async function extendTemporaryWorkspace(headers: Headers, expectedOwner?: string | null, expectedExpiry?: string) {
  const token = temporaryToken(headers);
  return token ? extendWorkspace(hash(token), expectedOwner ?? null, expectedExpiry) : null;
}

export function extendSupportedWorkspace(ownerId: string, expectedExpiry?: string) {
  return extendWorkspace(null, ownerId, expectedExpiry);
}

async function clearWorkspaceImportBudgets(email: string) {
  const ownerId = email.split('@')[0];
  await Promise.allSettled([clearWorkspacePdfBudget(email), clearWorkspaceSpreadsheetBudget(ownerId), clearWorkspaceWebsiteImport(ownerId)]);
}

export async function deleteTemporaryWorkspace(email: string) {
  const result = await deleteWorkspaceAccount(email, {
    transaction: workspaceTransaction,
    vectorIndex: workspaceVectorIndex(5000),
    apply: true,
    temporaryOnly: true,
  });
  if (result.applied) await clearWorkspaceImportBudgets(email);
  return result;
}

export async function deleteSupportedWorkspace(ownerId: string) {
  const { rows: [session] } = await workspacePool().query<{ email: string }>(
    `SELECT u.email FROM workspace_temporary_session s JOIN workspace_auth_user u ON u.id = s.owner_id
     WHERE s.owner_id = $1`, [ownerId],
  );
  if (session) await deleteTemporaryWorkspace(session.email);
}

export async function cleanupTemporaryWorkspaces(limit = 10) {
  const { rows } = await workspacePool().query<{ email: string }>(
    `SELECT u.email FROM workspace_temporary_session s JOIN workspace_auth_user u ON u.id = s.owner_id
     WHERE s.expires_at <= now() ORDER BY s.expires_at LIMIT $1`, [limit],
  );
  let removed = 0;
  let failed = 0;
  const deadline = Date.now() + 45000;
  for (const { email } of rows) {
    if (Date.now() >= deadline) return { removed, failed, more: true };
    // Recheck expiry while holding the same owner lock used by deletion and indexing.
    try {
      const result = await deleteWorkspaceAccount(email, {
        transaction: workspaceTransaction,
        vectorIndex: workspaceVectorIndex(5000),
        apply: true,
        expiredOnly: true,
      });
      if (result.applied) {
        await clearWorkspaceImportBudgets(email);
        removed += 1;
      }
    } catch {
      failed += 1;
    }
  }
  return { removed, failed, more: rows.length === limit };
}
