import { workspaceAnalyticsSchema } from './analytics-schema';
import { getWorkspaceRoster } from './data';
import { workspacePool } from './db';
import type { StaffDashboardData, StaffGeminiUsage, StaffSourceMetrics } from './staff-contracts';
import { conversationStudentId } from './students';
import type { SessionMode } from '@/lib/types';

type DashboardChat = {
  id: string; studentId: string; title: string; mode: SessionMode;
  requestedAt: Date; lastActiveAt: Date | null; preview: string | null;
};

type DashboardMessages = Pick<StaffDashboardData, 'messages' | 'replyTimes' | 'activity' | 'activityWindow' | 'replyModels'> & { observedAt: Date };

const messageCounts = `count(*)::int AS total,
  count(*) FILTER (WHERE role = 'guest')::int AS student,
  count(*) FILTER (WHERE role = 'ai')::int AS ai,
  count(*) FILTER (WHERE role = 'admin')::int AS staff`;

function readMessages(ownerId: string, trackModels: boolean) {
  return workspacePool().query<DashboardMessages>(
    `WITH activity_bounds AS (
       -- Start with ten-minute buckets and add five minutes as each hour band begins.
       SELECT created_at AS started_at, now() AS observed_at,
         5 + 5 * GREATEST(1, ceil(EXTRACT(epoch FROM now() - created_at) / 3600)::int) AS interval_minutes
       FROM workspace_temporary_session WHERE owner_id = $1
     ), activity_window AS (
       SELECT started_at, observed_at, interval_minutes, make_interval(mins => interval_minutes) AS bucket_width
       FROM activity_bounds
     ), messages AS (
       SELECT conversation_id, role, position, created_at, ${trackModels ? 'reply_model' : 'NULL::text AS reply_model'}
       FROM workspace_message WHERE workspace_id = $1 AND sources->>'kind' IS DISTINCT FROM 'summary'
     ), timeline AS (
       SELECT date_bin(w.bucket_width, m.created_at, w.started_at) AS start, ${messageCounts}
       FROM messages m CROSS JOIN activity_window w
       WHERE m.created_at >= w.started_at AND m.created_at < w.observed_at GROUP BY 1
     ), activity_buckets AS (
       SELECT b.start, LEAST(b.start + w.bucket_width, w.observed_at) AS "end",
         COALESCE(t.total, 0) AS total, COALESCE(t.student, 0) AS student,
         COALESCE(t.ai, 0) AS ai, COALESCE(t.staff, 0) AS staff
       FROM activity_window w
       CROSS JOIN LATERAL generate_series(w.started_at, w.observed_at, w.bucket_width) AS b(start)
       LEFT JOIN timeline t ON t.start = b.start
       WHERE b.start < w.observed_at
     ), turns AS (
       SELECT conversation_id, role, created_at,
         count(*) FILTER (WHERE role <> 'guest') OVER (
           PARTITION BY conversation_id ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
         ) AS turn
       FROM messages
     ), replies AS (
       SELECT CASE max(role) FILTER (WHERE role <> 'guest') WHEN 'ai' THEN 'ai' ELSE 'staff' END AS role,
         greatest(0, EXTRACT(epoch FROM min(created_at) FILTER (WHERE role <> 'guest') - min(created_at) FILTER (WHERE role = 'guest'))) AS seconds
       FROM turns GROUP BY conversation_id, turn
       HAVING bool_or(role = 'guest') AND bool_or(role <> 'guest')
     ), reply_times AS (
       SELECT role, min(seconds) AS "fastestSeconds", avg(seconds) AS "averageSeconds",
         max(seconds) AS "slowestSeconds", count(*)::int AS samples
       FROM replies GROUP BY role
     ), models AS (
       SELECT reply_model AS model, count(*)::int AS count
       FROM messages WHERE role = 'ai' AND reply_model IS NOT NULL GROUP BY reply_model
     ), totals AS (SELECT ${messageCounts} FROM messages)
     SELECT to_jsonb(totals) AS messages, now() AS "observedAt",
       COALESCE((SELECT jsonb_agg(b.* ORDER BY b.start) FROM activity_buckets b), '[]') AS activity,
       (SELECT jsonb_build_object('startedAt', started_at, 'intervalMinutes', interval_minutes) FROM activity_window) AS "activityWindow",
       COALESCE((SELECT jsonb_agg(r.*) FROM reply_times r), '[]') AS "replyTimes",
       COALESCE((SELECT jsonb_object_agg(model, count) FROM models), '{}') AS "replyModels"
     FROM totals`, [ownerId],
  ).then(({ rows: [result] }) => result);
}

// Keep the combined count in the response for dashboard tabs opened before the split.
function readSources(ownerId: string, trackSizes: boolean) {
  return workspacePool().query<StaffSourceMetrics>(
    `WITH sources AS (
       SELECT enabled, inherited, row_count, ${trackSizes ? 'original_size_bytes' : 'NULL::integer AS original_size_bytes'},
         jsonb_array_length(sheets) AS sheets,
         CASE WHEN sheets->0->'website' IS NOT NULL THEN 'website'
           WHEN lower(filename) LIKE '%.csv' THEN 'csv'
           WHEN lower(filename) ~ '\\.(xlsx|xls)$' THEN 'excel'
           WHEN lower(filename) LIKE '%.pdf' THEN 'pdf' ELSE 'other' END AS format
       FROM workspace_source WHERE workspace_id = $1
     )
     SELECT count(*)::int AS total, count(*) FILTER (WHERE enabled)::int AS enabled,
       count(*) FILTER (WHERE inherited)::int AS inherited,
       count(*) FILTER (WHERE format = 'csv')::int AS csv, count(*) FILTER (WHERE format = 'excel')::int AS excel,
       count(*) FILTER (WHERE format = 'pdf')::int AS pdf, count(*) FILTER (WHERE format = 'website')::int AS websites,
       count(*) FILTER (WHERE format = 'other')::int AS other,
       COALESCE(sum(row_count) FILTER (WHERE format = 'csv'), 0)::int AS "csvRows",
       COALESCE(sum(row_count) FILTER (WHERE format = 'excel'), 0)::int AS "excelRows",
       COALESCE(sum(sheets) FILTER (WHERE format = 'pdf'), 0)::int AS "pdfPages",
       sum(original_size_bytes)::int AS bytes, count(original_size_bytes)::int AS "filesWithSize"
     FROM sources`, [ownerId],
  ).then(({ rows: [result] }) => ({ ...result, spreadsheetRows: result.csvRows + result.excelRows }));
}

function readGeminiUsage(ownerId: string) {
  return workspacePool().query<StaffGeminiUsage>(
    `SELECT purpose, model, count(*)::int AS requests, count(*) FILTER (WHERE NOT responded)::int AS failures,
       sum(input_tokens)::float8 AS "inputTokens", sum(output_tokens)::float8 AS "outputTokens",
       sum(total_tokens)::float8 AS "totalTokens", count(total_tokens)::int AS measured
     FROM workspace_gemini_usage WHERE workspace_id = $1 GROUP BY purpose, model ORDER BY purpose, model`, [ownerId],
  ).then(({ rows }) => rows);
}

export async function getStaffDashboard(ownerId: string): Promise<StaffDashboardData> {
  const pool = workspacePool();
  const schema = workspaceAnalyticsSchema(pool);
  const [roster, { rows: chats }, messages, sources, gemini] = await Promise.all([
    getWorkspaceRoster(ownerId),
    pool.query<DashboardChat>(
      `SELECT c.id, ${conversationStudentId} AS "studentId", c.title, c.mode,
         COALESCE((to_jsonb(c)->>'staff_requested_at')::timestamptz, c.updated_at) AS "requestedAt",
         student.created_at AS "lastActiveAt", student.preview
       FROM workspace_conversation c LEFT JOIN LATERAL (
         SELECT created_at, left(body, 160) AS preview FROM workspace_message m
         WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id AND m.role = 'guest'
         ORDER BY position DESC LIMIT 1
       ) student ON true WHERE c.workspace_id = $1
       ORDER BY student.created_at DESC NULLS LAST, c.id`, [ownerId],
    ),
    schema.then(({ available }) => readMessages(ownerId, available)),
    schema.then(({ available }) => readSources(ownerId, available)),
    schema.then(({ gemini: available }) => available ? readGeminiUsage(ownerId) : null),
  ]);

  const names = new Map(roster.students.map(({ id, name }) => [id, name]));
  const studentName = (id: string) => names.get(id) ?? 'Unknown student';
  const conversations = { total: chats.length, active: 0, ended: 0, empty: 0, ai: 0, staff: 0, waiting: 0 };
  const participants = new Set<string>();
  const recent: StaffDashboardData['recent'] = [];
  const waiting: StaffDashboardData['waiting'] = [];
  for (const chat of chats) {
    if (chat.mode === 'ended') conversations.ended++;
    else if (chat.mode === 'ai' && !chat.lastActiveAt) conversations.empty++;
    else {
      conversations.active++;
      if (chat.mode === 'ai') conversations.ai++;
      else if (chat.mode === 'human') conversations.staff++;
      else {
        conversations.waiting++;
        waiting.push({ id: chat.id, studentId: chat.studentId, studentName: studentName(chat.studentId),
          title: chat.title, requestedAt: chat.requestedAt.toISOString() });
      }
    }
    if (chat.lastActiveAt) {
      participants.add(chat.studentId);
      recent.push({ id: chat.id, title: chat.title, studentId: chat.studentId, studentName: studentName(chat.studentId),
        preview: chat.preview ?? '', lastActiveAt: chat.lastActiveAt.toISOString() });
    }
  }

  return {
    ...messages, observedAt: messages.observedAt.toISOString(),
    students: { total: roster.students.length, participating: participants.size,
      conversationsPerStudent: participants.size ? recent.length / participants.size : null,
      messagesPerStudent: participants.size ? messages.messages.student / participants.size : null },
    conversations, sources, gemini, recent,
    waiting: waiting.sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).slice(0, 5),
  };
}
