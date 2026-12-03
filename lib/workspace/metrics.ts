import type { WorkspaceMetrics } from './contracts';
import { workspacePool } from './db';

const staffConversation = `(c.mode IN ('requested', 'human') OR EXISTS (
  SELECT 1 FROM workspace_message m
  WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id AND m.role = 'guest'
))`;

export async function activeWorkspaceDirectory() {
  const { rows } = await workspacePool().query<{ id: string; name: string; expiresAt: Date }>(
    `SELECT p.owner_id AS id, p.display_name AS name, s.expires_at AS "expiresAt"
     FROM workspace_temporary_session s JOIN workspace_profile p ON p.owner_id = s.owner_id
     WHERE s.expires_at > now() ORDER BY s.created_at DESC`,
  );
  return rows;
}

export function workspaceDirectory() {
  return workspacePool().query<{ id: string; name: string; expiresAt: Date; openChats: number; waiting: number }>(
    `SELECT p.owner_id AS id, p.display_name AS name, s.expires_at AS "expiresAt",
      (SELECT count(*)::int FROM workspace_conversation c WHERE c.workspace_id = p.owner_id AND c.mode <> 'ended' AND ${staffConversation}) AS "openChats",
      (SELECT count(*)::int FROM workspace_conversation c WHERE c.workspace_id = p.owner_id AND c.mode = 'requested') AS waiting
     FROM workspace_temporary_session s JOIN workspace_profile p ON p.owner_id = s.owner_id
     WHERE s.expires_at > now() ORDER BY s.created_at DESC`,
  ).then(({ rows }) => rows);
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
