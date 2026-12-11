import type { WorkspaceMetrics } from './contracts';
import { dashboardMessageCounts, dashboardSourceFormat } from './dashboard-sql';
import { workspacePool, type WorkspaceQuery } from './db';
import type { PlatformWorkspaceActivity } from './platform-activity';
import { conversationStudentId } from './students';

const staffConversation = `(c.mode IN ('requested', 'human') OR EXISTS (
  SELECT 1 FROM workspace_message m
  WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id AND m.role = 'guest'
))`;

export async function activeWorkspaceDirectory(client: WorkspaceQuery = workspacePool()) {
  const { rows } = await client.query<{ id: string; name: string; expiresAt: Date }>(
    `SELECT p.owner_id AS id, p.display_name AS name, s.expires_at AS "expiresAt"
     FROM workspace_temporary_session s JOIN workspace_profile p ON p.owner_id = s.owner_id
     WHERE s.expires_at > statement_timestamp() ORDER BY s.created_at DESC`,
  );
  return rows;
}

type WorkspaceActivityRow = Omit<PlatformWorkspaceActivity, 'startedAt' | 'expiresAt' | 'lastActiveAt'> & {
  startedAt: Date; expiresAt: Date; lastActiveAt: Date | null;
};

function readPlatformActivity(additionalStudents: boolean) {
  return workspacePool().query<WorkspaceActivityRow>(
    `WITH active AS (
       SELECT p.owner_id AS id, p.display_name AS name, s.created_at, s.expires_at
       FROM workspace_temporary_session s JOIN workspace_profile p ON p.owner_id = s.owner_id
       WHERE s.expires_at > now()
     ), roster AS (
       ${additionalStudents
         ? `SELECT s.workspace_id, count(*)::int AS additional
            FROM workspace_additional_student s JOIN active a ON s.workspace_id = a.id GROUP BY s.workspace_id`
         : 'SELECT NULL::text AS workspace_id, 0::int AS additional WHERE false'}
     ), messages_by_chat AS (
       SELECT m.workspace_id, m.conversation_id, ${dashboardMessageCounts},
         max(m.created_at) FILTER (WHERE m.role IN ('guest', 'admin')) AS last_active_at
       FROM workspace_message m JOIN active a ON m.workspace_id = a.id
       WHERE m.sources->>'kind' IS DISTINCT FROM 'summary'
       GROUP BY m.workspace_id, m.conversation_id
     ), chats AS (
       SELECT c.workspace_id, c.mode, ${conversationStudentId} AS student_id, m.total, m.student, m.ai, m.staff,
         m.last_active_at, COALESCE(m.student, 0) > 0 AS started
       FROM workspace_conversation c JOIN active a ON c.workspace_id = a.id
       LEFT JOIN messages_by_chat m ON m.workspace_id = c.workspace_id AND m.conversation_id = c.id
     ), chat_totals AS (
       SELECT workspace_id,
         count(DISTINCT student_id) FILTER (WHERE started)::int AS participating,
         count(*)::int AS chats, count(*) FILTER (WHERE started)::int AS started,
         count(*) FILTER (WHERE mode <> 'ended' AND (mode <> 'ai' OR started))::int AS active,
         count(*) FILTER (WHERE mode = 'ended')::int AS ended,
         count(*) FILTER (WHERE mode = 'ai' AND NOT started)::int AS empty,
         count(*) FILTER (WHERE mode = 'requested')::int AS waiting,
         COALESCE(sum(total), 0)::int AS messages, COALESCE(sum(student), 0)::int AS student,
         COALESCE(sum(ai), 0)::int AS ai, COALESCE(sum(staff), 0)::int AS staff,
         max(last_active_at) AS last_active_at
       FROM chats GROUP BY workspace_id
     ), sources AS (
       SELECT s.workspace_id, s.inherited, ${dashboardSourceFormat} AS format
       FROM workspace_source s JOIN active a ON s.workspace_id = a.id
     ), source_totals AS (
       SELECT workspace_id, count(*)::int AS total, count(*) FILTER (WHERE inherited)::int AS inherited,
         count(*) FILTER (WHERE NOT inherited AND format = 'csv')::int AS csv,
         count(*) FILTER (WHERE NOT inherited AND format = 'excel')::int AS excel,
         count(*) FILTER (WHERE NOT inherited AND format = 'pdf')::int AS pdf,
         count(*) FILTER (WHERE NOT inherited AND format = 'website')::int AS websites,
         count(*) FILTER (WHERE NOT inherited AND format = 'other')::int AS other
       FROM sources GROUP BY workspace_id
     )
     SELECT a.id, a.name, a.created_at AS "startedAt", a.expires_at AS "expiresAt", c.last_active_at AS "lastActiveAt",
       jsonb_build_object('total', 1 + COALESCE(r.additional, 0), 'participating', COALESCE(c.participating, 0)) AS students,
       jsonb_build_object('total', COALESCE(s.total, 0), 'inherited', COALESCE(s.inherited, 0),
         'csv', COALESCE(s.csv, 0), 'excel', COALESCE(s.excel, 0), 'pdf', COALESCE(s.pdf, 0),
         'websites', COALESCE(s.websites, 0), 'other', COALESCE(s.other, 0)) AS sources,
       jsonb_build_object('total', COALESCE(c.chats, 0), 'started', COALESCE(c.started, 0), 'active', COALESCE(c.active, 0),
         'ended', COALESCE(c.ended, 0), 'empty', COALESCE(c.empty, 0), 'waiting', COALESCE(c.waiting, 0)) AS chats,
       jsonb_build_object('total', COALESCE(c.messages, 0), 'student', COALESCE(c.student, 0),
         'ai', COALESCE(c.ai, 0), 'staff', COALESCE(c.staff, 0)) AS messages
     FROM active a
     LEFT JOIN roster r ON r.workspace_id = a.id
     LEFT JOIN chat_totals c ON c.workspace_id = a.id
     LEFT JOIN source_totals s ON s.workspace_id = a.id
     ORDER BY a.created_at DESC, a.id`,
  );
}

export async function workspacePlatformActivity(): Promise<PlatformWorkspaceActivity[]> {
  const { rows } = await readPlatformActivity(true).catch(error => {
    // Match the single-student fallback used by workspaces before migration 005.
    if ((error as { code?: string }).code !== '42P01') throw error;
    return readPlatformActivity(false);
  });
  return rows.map(row => ({
    ...row, startedAt: row.startedAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
    lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
  }));
}

export async function activeWorkspaceMetrics(ownerId: string) {
  const { rows: [metrics] } = await workspacePool().query<WorkspaceMetrics>(
    `WITH active AS (
       SELECT owner_id AS id FROM workspace_temporary_session
       WHERE expires_at > now() AND owner_id = $1
     ), message_counts AS (
       SELECT count(*)::int AS messages,
         count(*) FILTER (WHERE m.role = 'ai' AND m.sources->>'kind' IS DISTINCT FROM 'summary')::int AS "aiReplies"
       FROM workspace_message m JOIN active a ON m.workspace_id = a.id
     )
     SELECT
       (SELECT count(*)::int FROM workspace_conversation c JOIN active a ON c.workspace_id = a.id WHERE ${staffConversation}) AS conversations,
       message_counts.messages, message_counts."aiReplies",
       (SELECT count(*)::int FROM workspace_activity e JOIN active a ON e.workspace_id = a.id WHERE e.kind = 'handoff') AS handoffs
     FROM message_counts`,
    [ownerId],
  );
  return metrics;
}
