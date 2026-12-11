import { createDemoStudent } from '@/lib/demo-profile';
import { isAvailableGeminiModel } from '@/lib/gemini-models';
import { workspacePool, workspaceTransaction } from './db';
import { WorkspaceError } from './error';
import { listWorkspaceSources } from './sources';
import { readWorkspaceStarterSources, storeWorkspaceStarterSources } from './starter-source';
import { WORKSPACE_MAX_STUDENTS, type WorkspaceData, type WorkspaceConversation, type WorkspaceRoster } from './contracts';
import { conversationStudentId, listAdditionalStudents, profileStudentId } from './students';

export async function getWorkspaceRoster(ownerId: string): Promise<WorkspaceRoster> {
  const pool = workspacePool();
  const [{ rows: [profile] }, additionalStudents] = await Promise.all([
    pool.query<{ display_name: string; student_name: string; student_program: string; student_id: string; primary_removal_enabled: boolean }>(
      `SELECT p.display_name, p.student_name, p.student_program,
        ${profileStudentId} AS student_id, to_jsonb(p) ? 'primary_student_id' AS primary_removal_enabled
       FROM workspace_profile p WHERE owner_id = $1`, [ownerId],
    ),
    listAdditionalStudents(ownerId),
  ]);
  if (!profile) throw new WorkspaceError('Set an organization name in Staff settings to restore this workspace profile.', 409);
  const student = { id: profile.student_id, name: profile.student_name, program: profile.student_program };
  return {
    profile: { email: '', displayName: profile.display_name },
    student,
    students: [student, ...(additionalStudents ?? [])],
    studentLimit: additionalStudents === null ? 1 : WORKSPACE_MAX_STUDENTS,
    primaryStudentRemovalEnabled: profile.primary_removal_enabled,
  };
}

export async function listWorkspaceConversations(ownerId: string, studentId?: string, { staffOnly = false, id }: { staffOnly?: boolean; id?: string } = {}) {
  const { rows } = await workspacePool().query<WorkspaceConversation>(
      `SELECT c.id, c.title, c.mode, c.revision, c.updated_at AS "updatedAt",
        to_jsonb(c)->>'gemini_model' AS "geminiModel", ${conversationStudentId} AS "studentId",
        (to_jsonb(c)->>'staff_requested_at')::timestamptz AS "requestedAt",
        history."messageCount", history."hasStudentMessage",
        (SELECT CASE WHEN sources->>'kind' = 'summary' THEN 'Chat summary' ELSE left(body, 120) END FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id ORDER BY position DESC LIMIT 1) AS preview
       FROM workspace_conversation c
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS "messageCount", COALESCE(bool_or(m.role = 'guest'), false) AS "hasStudentMessage"
         FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id
       ) history
       WHERE c.workspace_id = $1 AND ($2::text IS NULL OR ${conversationStudentId} = $2)
         AND (NOT $3 OR history."hasStudentMessage" OR c.mode IN ('requested', 'human'))
         AND ($4::uuid IS NULL OR c.id = $4)
       ORDER BY c.updated_at DESC, c.id`,
    [ownerId, studentId ?? null, staffOnly, id ?? null],
  );
  return rows.map(({ geminiModel, ...conversation }) => ({ ...conversation, updatedAt: new Date(conversation.updatedAt).toISOString(),
    requestedAt: conversation.requestedAt ? new Date(conversation.requestedAt).toISOString() : null,
    geminiModel: isAvailableGeminiModel(geminiModel) ? geminiModel : null }));
}

export async function getWorkspaceData(ownerId: string, email: string): Promise<WorkspaceData> {
  const [roster, conversations, sources, lifetimeResult] = await Promise.all([
    getWorkspaceRoster(ownerId),
    listWorkspaceConversations(ownerId),
    listWorkspaceSources(ownerId),
    workspacePool().query<{ expiresAt: Date; maxExpiresAt: Date }>(
      'SELECT expires_at AS "expiresAt", max_expires_at AS "maxExpiresAt" FROM workspace_temporary_session WHERE owner_id = $1', [ownerId],
    ),
  ]);
  const lifetime = lifetimeResult.rows[0];
  if (!lifetime) throw new WorkspaceError('Open a temporary workspace to continue.', 401);
  return {
    ...roster,
    workspaceKey: ownerId,
    lifetime: { expiresAt: lifetime.expiresAt.toISOString(), maxExpiresAt: lifetime.maxExpiresAt.toISOString() },
    conversations, sources,
    pdfUploadsEnabled: Boolean(process.env.LLAMA_CLOUD_API_KEY),
    websiteImportsEnabled: Boolean(process.env.FIRECRAWL_API_KEY),
  };
}

export async function saveWorkspaceProfile(ownerId: string, displayName: string) {
  await workspaceTransaction(async (client) => {
    const student = createDemoStudent();
    const created = await client.query(
      `INSERT INTO workspace_profile (owner_id, display_name, student_name, student_program)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [ownerId, displayName, student.name, student.program],
    );
    if (created.rowCount) {
      await storeWorkspaceStarterSources(client, ownerId, await readWorkspaceStarterSources());
    } else {
      await client.query('UPDATE workspace_profile SET display_name = $2 WHERE owner_id = $1', [ownerId, displayName]);
    }
  });
}

export async function workspaceMetrics() {
  const { rows: [metrics] } = await workspacePool().query<{
    workspaces: number; active: number; guestMessages: number; uploads: number; aiFailures: number; handoffs: number;
  }>(
    `SELECT
      (SELECT count(*)::int FROM workspace_profile) AS workspaces,
      count(DISTINCT workspace_id)::int AS active,
      (count(*) FILTER (WHERE kind = 'guest_message'))::int AS "guestMessages",
      (count(*) FILTER (WHERE kind = 'upload'))::int AS uploads,
      (count(*) FILTER (WHERE kind = 'ai_failure'))::int AS "aiFailures",
      (count(*) FILTER (WHERE kind = 'handoff'))::int AS handoffs
     FROM workspace_activity WHERE created_at >= now() - interval '7 days'`,
  );
  return metrics;
}
