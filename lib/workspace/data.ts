import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { getGuestId, UUID_RE } from '@/lib/guest-auth';
import { guestSessionsKey, redis, sessionMessagesKey, sessionMetaKey } from '@/lib/redis';
import type { SessionMessage, SessionMeta } from '@/lib/types';
import { workspacePool, workspaceTransaction } from './db';
import { WorkspaceError } from './http';
import { parseWorkspaceSpreadsheet, STARTER_SOURCE_CSV, STARTER_SOURCE_NAME } from './spreadsheet';
import { storeWorkspaceSource } from './sources';
import type { WorkspaceData, WorkspaceConversation, WorkspaceSource } from './contracts';

export async function getWorkspaceData(ownerId: string, email: string): Promise<WorkspaceData> {
  const pool = workspacePool();
  const [profile, conversations, sources, lifetimeResult] = await Promise.all([
    pool.query<{ display_name: string; student_name: string; student_program: string }>(
      `SELECT display_name, COALESCE(to_jsonb(p)->>'student_name', 'Jamie Chen') AS student_name,
        COALESCE(to_jsonb(p)->>'student_program', 'Computer Science') AS student_program
       FROM workspace_profile p WHERE owner_id = $1`, [ownerId],
    ),
    pool.query<WorkspaceConversation>(
      `SELECT c.id, c.title, c.mode, c.revision, c.updated_at AS "updatedAt",
        to_jsonb(c)->>'gemini_model' AS "geminiModel",
        (SELECT count(*)::int FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id) AS "messageCount",
        (SELECT CASE WHEN sources->>'kind' = 'summary' THEN 'Conversation summary' ELSE left(body, 120) END FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id ORDER BY position DESC LIMIT 1) AS preview
       FROM workspace_conversation c WHERE workspace_id = $1 ORDER BY updated_at DESC`,
      [ownerId],
    ),
    pool.query<WorkspaceSource>(
      'SELECT id, filename, row_count AS "rowCount", created_at AS "createdAt" FROM workspace_source WHERE workspace_id = $1 ORDER BY created_at DESC',
      [ownerId],
    ),
    pool.query<{ expiresAt: Date; maxExpiresAt: Date }>(
      'SELECT expires_at AS "expiresAt", max_expires_at AS "maxExpiresAt" FROM workspace_temporary_session WHERE owner_id = $1', [ownerId],
    ),
  ]);
  const lifetime = lifetimeResult.rows[0];
  if (!lifetime) throw new WorkspaceError('Open a temporary workspace to continue.', 401);
  return {
    profile: { email: '', displayName: profile.rows[0]?.display_name ?? null },
    student: { name: profile.rows[0]?.student_name ?? 'Jamie Chen', program: profile.rows[0]?.student_program ?? 'Computer Science' },
    lifetime: { expiresAt: lifetime.expiresAt.toISOString(), maxExpiresAt: lifetime.maxExpiresAt.toISOString() },
    conversations: conversations.rows, sources: sources.rows,
  };
}

export async function saveWorkspaceProfile(ownerId: string, displayName: string) {
  await workspaceTransaction(async (client) => {
    const created = await client.query(
      'INSERT INTO workspace_profile (owner_id, display_name) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [ownerId, displayName],
    );
    if (created.rowCount) {
      await storeWorkspaceSource(client, ownerId, STARTER_SOURCE_NAME, parseWorkspaceSpreadsheet(STARTER_SOURCE_CSV));
    } else {
      await client.query('UPDATE workspace_profile SET display_name = $2 WHERE owner_id = $1', [ownerId, displayName]);
    }
  });
}

export async function copyLatestGuestChat(request: NextRequest, ownerId: string) {
  const guestId = await getGuestId(request);
  if (!guestId) throw new WorkspaceError('There is no guest chat in this browser to bring over.', 404);
  const [guestSessionId] = await redis.zrange<string[]>(guestSessionsKey(guestId), 0, 0, { rev: true });
  if (!guestSessionId || !UUID_RE.test(guestSessionId)) throw new WorkspaceError('There is no guest chat in this browser to bring over.', 404);

  const [metadata, messages] = await Promise.all([
    redis.get<SessionMeta>(sessionMetaKey(guestSessionId)),
    redis.get<SessionMessage[]>(sessionMessagesKey(guestSessionId)),
  ]);
  if (metadata?.guestId !== guestId || !messages?.length) throw new WorkspaceError('There is no guest chat in this browser to bring over.', 404);

  return workspaceTransaction(async (client) => {
    const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [ownerId]);
    if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
    const id = randomUUID();
    const inserted = await client.query(
      `INSERT INTO workspace_conversation (id, workspace_id, title, guest_session_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT (guest_session_id) DO NOTHING`,
      [id, ownerId, metadata.title || 'Guest conversation', guestSessionId],
    );
    if (!inserted.rowCount) {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM workspace_conversation WHERE workspace_id = $1 AND guest_session_id = $2',
        [ownerId, guestSessionId],
      );
      if (!existing.rowCount) throw new WorkspaceError('This guest chat is unavailable to import.', 409);
      return { id: existing.rows[0].id, copied: false };
    }

    const rows = messages.map((message) => ({
      id: randomUUID(), role: message.role, body: message.text, ts: message.timestamp, sources: message.sources ?? [],
    }));
    await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, created_at, sources)
       SELECT (item->>'id')::uuid, $1, $2, item->>'role', item->>'body', (item->>'ts')::timestamptz, item->'sources'
       FROM jsonb_array_elements($3) WITH ORDINALITY AS source(item, position)
       ORDER BY position`,
      [ownerId, id, JSON.stringify(rows)],
    );
    return { id, copied: true };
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
