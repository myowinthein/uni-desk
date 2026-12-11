import { randomUUID } from 'node:crypto';
import { isAvailableGeminiModel, type ModelId } from '@/lib/gemini-models';
import { isUntitledChat, UNTITLED_CHAT, WORKSPACE_PENDING_CHAT_TITLE } from '@/lib/chat-title';
import { checkWorkspaceAiBudget } from './ai-budget';
import { RedisServiceError } from '@/lib/redis-error';
import type { AnswerSource, SessionMode } from '@/lib/types';
import { workspaceAnalyticsSchema } from './analytics-schema';
import { workspacePool, workspaceTransaction, type WorkspaceQuery } from './db';
import { WorkspaceError } from './error';
import { isWorkspaceReplyRetryable, WORKSPACE_MAX_CONVERSATIONS, type WorkspaceConversation, type WorkspaceConversationUpdate, type WorkspaceMessage, type WorkspaceModeUpdate, type WorkspaceThread } from './contracts';
import { conversationStudentId, lockWorkspaceProfile, requireWorkspaceStudent } from './students';

type Action = 'request' | 'join' | 'leave' | 'end';
const maxMessages = 160;
const replyPendingMs = 65_000;

const conversationColumns = 'id, title, mode, revision, updated_at AS "updatedAt"';

const activeWorkspace = `EXISTS (
  SELECT 1 FROM workspace_temporary_session s WHERE s.owner_id = $1 AND s.expires_at > clock_timestamp()
)`;

export async function createWorkspaceConversation(ownerId: string, requestedStudentId?: string) {
  return workspaceTransaction(async (client) => {
    const profile = await lockWorkspaceProfile(client, ownerId);
    const studentId = requestedStudentId ?? profile.studentId;
    await requireWorkspaceStudent(client, ownerId, studentId, profile.studentId, profile.additionalEnabled);
    const primary = studentId === profile.studentId;
    const { rows: [conversation] } = await client.query<WorkspaceConversation>(
      `WITH empty_chat AS (
        SELECT ${conversationColumns}, to_jsonb(c)->>'gemini_model' AS "geminiModel"
        FROM workspace_conversation c
        WHERE workspace_id = $1 AND ${conversationStudentId} = $2::text AND mode <> 'ended'
          AND NOT EXISTS (SELECT 1 FROM workspace_message m WHERE m.conversation_id = c.id AND m.workspace_id = c.workspace_id)
        ORDER BY updated_at DESC LIMIT 1
      ), created AS (
        INSERT INTO workspace_conversation (id, workspace_id, title${primary ? '' : ', student_id'})
        SELECT $3::uuid, $1, $4${primary ? '' : ', $2::uuid'}
        WHERE NOT EXISTS (SELECT 1 FROM empty_chat)
          AND (SELECT count(*) FROM workspace_conversation WHERE workspace_id = $1) < $5
        RETURNING ${conversationColumns}, NULL::text AS "geminiModel"
      )
      SELECT * FROM empty_chat UNION ALL SELECT * FROM created`,
      [ownerId, studentId, randomUUID(), UNTITLED_CHAT, WORKSPACE_MAX_CONVERSATIONS],
    );
    if (!conversation) throw new WorkspaceError('This workspace has reached its chat limit.', 409);
    const { geminiModel } = conversation;
    return { ...conversation, geminiModel: isAvailableGeminiModel(geminiModel) ? geminiModel : null,
      studentId, messageCount: 0, hasStudentMessage: false, preview: null };
  }, { retryRollback: true });
}

export async function getWorkspaceThread(ownerId: string, id: string, activeOnly = false, after?: string): Promise<WorkspaceThread> {
  const { rows: [thread] } = await workspacePool().query<WorkspaceConversation & { messages: WorkspaceMessage[]; anchor: string | null }>(
    `SELECT c.id, c.title, c.mode, c.revision, c.updated_at AS "updatedAt",
      (to_jsonb(c)->>'staff_requested_at')::timestamptz AS "requestedAt",
      to_jsonb(c)->>'gemini_model' AS "geminiModel", ${conversationStudentId} AS "studentId",
      anchor.id AS anchor, history."messageCount", history."hasStudentMessage", COALESCE(history.messages, '[]') AS messages
     FROM workspace_conversation c
     LEFT JOIN workspace_message anchor ON anchor.workspace_id = c.workspace_id AND anchor.conversation_id = c.id AND anchor.id = $4
     CROSS JOIN LATERAL (
        SELECT count(*)::int AS "messageCount", COALESCE(bool_or(m.role = 'guest'), false) AS "hasStudentMessage",
          jsonb_agg(jsonb_build_object(
          'id', m.id, 'role', m.role, 'text', m.body, 'timestamp', m.created_at,
          'clientMessageId', m.request_id,
          'kind', m.sources->>'kind',
          'replyPendingUntil', m.sources->>'replyPendingUntil',
          'replyRevision', m.sources->'replyRevision',
          'replyError', m.sources->>'replyError',
          'sources', CASE WHEN jsonb_typeof(m.sources) = 'array' THEN m.sources ELSE '[]'::jsonb END
        ) ORDER BY m.position) FILTER (WHERE anchor.position IS NULL OR m.position >= anchor.position) AS messages
        FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id
     ) history WHERE c.workspace_id = $1 AND c.id = $2 AND (NOT $3 OR ${activeWorkspace})`,
    [ownerId, id, activeOnly, after ?? null],
  );
  if (!thread) throw new WorkspaceError('Chat not found.', 404);
  const { messages, geminiModel, anchor, ...conversation } = thread;
  const last = messages.at(-1);
  return {
    conversation: {
      ...conversation,
      updatedAt: new Date(conversation.updatedAt).toISOString(),
      requestedAt: conversation.requestedAt ? new Date(conversation.requestedAt).toISOString() : null,
      geminiModel: isAvailableGeminiModel(geminiModel) ? geminiModel : null,
      preview: last?.kind === 'summary' ? 'Chat summary' : last?.text ?? null,
    },
    messages,
    ...(anchor && { anchor }),
  };
}

export async function setWorkspaceConversationModel(ownerId: string, id: string, model: ModelId | null) {
  // Keep the turn revision unchanged so a model change cannot discard an in-flight reply.
  const { rows: [conversation] } = await workspacePool().query<WorkspaceConversationUpdate>(
    `UPDATE workspace_conversation SET gemini_model = $3,
       updated_at = GREATEST(updated_at + interval '1 millisecond', clock_timestamp())
     WHERE workspace_id = $1 AND id = $2
     RETURNING ${conversationColumns}, gemini_model AS "geminiModel"`,
    [ownerId, id, model],
  );
  if (!conversation) throw new WorkspaceError('Chat not found.', 404);
  return conversation;
}

export async function setWorkspaceEnded(ownerId: string, id: string, ended: boolean) {
  const { rows: [conversation] } = await workspacePool().query<WorkspaceModeUpdate>(
    `UPDATE workspace_conversation
     SET mode = $3, revision = revision + 1, updated_at = now()
     WHERE workspace_id = $1 AND id = $2 AND mode <> $3 AND ($3 = 'ended' OR mode = 'ended')
     RETURNING id, mode, revision, updated_at AS "updatedAt"`,
    [ownerId, id, ended ? 'ended' : 'ai'],
  );
  if (conversation) return conversation;
  const { rows: [current] } = await workspacePool().query<WorkspaceModeUpdate>(
    'SELECT id, mode, revision, updated_at AS "updatedAt" FROM workspace_conversation WHERE workspace_id = $1 AND id = $2',
    [ownerId, id],
  );
  if (!current) throw new WorkspaceError('Chat not found.', 404);
  return current;
}

export async function saveWorkspaceSummary(ownerId: string, id: string, throughId: string, text: string) {
  return workspaceTransaction(async (client) => {
    await lockConversation(client, ownerId, id);
    const { rows: [last] } = await client.query<{ id: string; kind: string | null }>(
      `SELECT id, sources->>'kind' AS kind FROM workspace_message
       WHERE workspace_id = $1 AND conversation_id = $2 ORDER BY position DESC LIMIT 1`,
      [ownerId, id],
    );
    if (last?.kind === 'summary') return;
    if (last?.id !== throughId) throw new WorkspaceError('The chat changed. Try summarizing again.', 409);
    // Older rows store a citation array. Summary rows have typed metadata and no citations.
    const saved = await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, sources)
       SELECT $3::uuid, $1, $2::uuid, 'ai', $4, '{"kind":"summary"}'::jsonb WHERE ${activeWorkspace}`,
      [ownerId, id, randomUUID(), text],
    );
    if (!saved.rowCount) throw new WorkspaceError('Your temporary workspace has expired.', 401);
    await touchWorkspaceConversation(client, ownerId, id);
  });
}

async function lockConversation(client: WorkspaceQuery, ownerId: string, id: string) {
  const { rows: [conversation] } = await client.query<WorkspaceModeUpdate & { revision: number; title: string; recordsRequestTime: boolean }>(
    `SELECT ${conversationColumns}, to_jsonb(c) ? 'staff_requested_at' AS "recordsRequestTime",
       to_jsonb(c)->>'staff_requested_at' AS "requestedAt"
     FROM workspace_conversation c WHERE workspace_id = $1 AND id = $2 FOR UPDATE`,
    [ownerId, id],
  );
  if (!conversation) throw new WorkspaceError('Chat not found.', 404);
  return conversation;
}

function nextMode(mode: SessionMode, action: Action): SessionMode {
  if (mode === 'ended') return mode;
  if (action === 'request' && mode === 'ai') return 'requested';
  if (action === 'join' && (mode === 'ai' || mode === 'requested')) return 'human';
  if (action === 'leave' && (mode === 'human' || mode === 'requested')) return 'ai';
  if (action === 'end') return 'ended';
  return mode;
}

export async function changeWorkspaceMode(ownerId: string, id: string, action: Action) {
  return workspaceTransaction(async (client) => {
    const conversation = await lockConversation(client, ownerId, id);
    const { mode } = conversation;
    const next = nextMode(mode, action);
    if (mode === next) {
      const { recordsRequestTime: _recordsRequestTime, ...update } = conversation;
      return update;
    }
    const requestedTime = conversation.recordsRequestTime ? ", staff_requested_at = CASE WHEN $3 = 'requested' THEN now() ELSE NULL END" : '';
    const { rows: [changed] } = await client.query<WorkspaceModeUpdate>(
      `UPDATE workspace_conversation SET mode = $3, revision = revision + 1, updated_at = now()${requestedTime}
       WHERE workspace_id = $1 AND id = $2 RETURNING ${conversationColumns},
       ${conversation.recordsRequestTime ? 'staff_requested_at' : 'NULL::timestamptz'} AS "requestedAt"`,
      [ownerId, id, next],
    );
    if (next === 'human') await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'handoff')", [ownerId]);
    return changed;
  });
}

export async function saveWorkspaceTurn(ownerId: string, id: string, requestId: string, role: 'guest' | 'admin', text: string) {
  return workspaceTransaction(async (client) => {
    const conversation = await lockConversation(client, ownerId, id);
    const existing = await client.query<{ role: string; body: string }>(
      'SELECT role, body FROM workspace_message WHERE workspace_id = $1 AND conversation_id = $2 AND request_id = $3',
      [ownerId, id, requestId],
    );
    if (existing.rowCount) {
      if (existing.rows[0].role !== role || existing.rows[0].body !== text) throw new WorkspaceError('This reply ID was already used.', 409);
      return { type: 'saved' } as const;
    }
    if (conversation.mode === 'ended' || (role === 'admin' && conversation.mode !== 'human')) {
      throw new WorkspaceError(role === 'admin' ? 'Take over the chat before replying.' : 'This chat has ended.', 409);
    }

    const count = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM workspace_message
       WHERE workspace_id = $1 AND conversation_id = $2 AND sources->>'kind' IS DISTINCT FROM 'summary'`,
      [ownerId, id],
    );
    if (count.rows[0].total >= maxMessages) throw new WorkspaceError('Start a new chat to keep going.', 409);

    const generate = role === 'guest' && conversation.mode === 'ai';
    const budgetReservation = `${id}:send:${requestId}`;
    let deferred = false;
    if (generate) {
      try {
        const limited = await checkWorkspaceAiBudget(ownerId, budgetReservation);
        if (limited) return { type: 'limit', response: limited } as const;
      } catch (error) {
        if (!(error instanceof RedisServiceError)) throw error;
        deferred = true;
      }
    }

    const revision = conversation.revision + 1;
    const replyState = deferred ? {
      budgetReservation,
      replyRevision: revision,
      replyError: 'Your question was saved. AI is temporarily unavailable. Retry the answer or ask for staff.',
    } : generate ? pendingReply(revision) : [];
    await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, request_id, role, body, sources)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), ownerId, id, requestId, role, text, JSON.stringify(replyState)],
    );
    const title = role === 'guest' && isUntitledChat(conversation.title)
      ? WORKSPACE_PENDING_CHAT_TITLE : conversation.title;
    await client.query(
      'UPDATE workspace_conversation SET title = $3, revision = $4, updated_at = now() WHERE workspace_id = $1 AND id = $2',
      [ownerId, id, title, revision],
    );
    if (role === 'guest') await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'guest_message')", [ownerId]);
    if (deferred) return { type: 'deferred' } as const;
    return generate ? { type: 'generate', revision } as const : { type: 'saved' } as const;
  });
}

export async function reserveWorkspaceReplyRetry(ownerId: string, id: string, messageId: string, expectedRevision: number) {
  return workspaceTransaction(async (client) => {
    const current = await lockConversation(client, ownerId, id);
    if (current.mode !== 'ai' || current.revision !== expectedRevision) return { type: 'changed' } as const;
    const { rows: [last] } = await client.query<Pick<WorkspaceMessage, 'id' | 'role' | 'replyPendingUntil' | 'replyRevision' | 'replyError'> & {
      body: string; budgetReservation: string | null;
    }>(
      `SELECT id, role, body, sources->>'replyPendingUntil' AS "replyPendingUntil", sources->'replyRevision' AS "replyRevision",
         sources->>'replyError' AS "replyError",
         sources->>'budgetReservation' AS "budgetReservation" FROM workspace_message
       WHERE workspace_id = $1 AND conversation_id = $2 AND sources->>'kind' IS DISTINCT FROM 'summary'
       ORDER BY position DESC LIMIT 1`,
      [ownerId, id],
    );
    if (last?.id !== messageId || last.role !== 'guest' || !isWorkspaceReplyRetryable(last, current.revision, Date.now())) {
      return { type: 'changed' } as const;
    }
    const limited = await checkWorkspaceAiBudget(ownerId, last.budgetReservation ?? `${id}:retry:${messageId}:${expectedRevision}`);
    if (limited) return { type: 'limit', response: limited } as const;
    const revision = current.revision + 1;
    await client.query(
      'UPDATE workspace_conversation SET revision = $3, updated_at = now() WHERE workspace_id = $1 AND id = $2',
      [ownerId, id, revision],
    );
    await client.query('UPDATE workspace_message SET sources = $3 WHERE workspace_id = $1 AND id = $2',
      [ownerId, messageId, JSON.stringify(pendingReply(revision))]);
    return { type: 'generate', revision, text: last.body } as const;
  });
}

function pendingReply(replyRevision: number) {
  return { replyPendingUntil: new Date(Date.now() + replyPendingMs).toISOString(), replyRevision };
}

function touchWorkspaceConversation(client: WorkspaceQuery, ownerId: string, id: string) {
  return client.query(`UPDATE workspace_conversation SET updated_at = GREATEST(updated_at + interval '1 millisecond', clock_timestamp())
    WHERE workspace_id = $1 AND id = $2`, [ownerId, id]);
}

export async function failWorkspaceReply(ownerId: string, id: string, revision: number, replyError: string) {
  return workspaceTransaction(async client => {
    const current = await lockConversation(client, ownerId, id);
    if (current.mode !== 'ai' || current.revision !== revision) return false;
    const changed = await client.query(
      `UPDATE workspace_message SET sources = $3 WHERE workspace_id = $1 AND conversation_id = $2 AND role = 'guest'
       AND id = (SELECT id FROM workspace_message WHERE workspace_id = $1 AND conversation_id = $2
         AND sources->>'kind' IS DISTINCT FROM 'summary' ORDER BY position DESC LIMIT 1)
       AND ${activeWorkspace}`, [ownerId, id, JSON.stringify({ replyRevision: revision, replyError })],
    );
    if (!changed.rowCount) return false;
    await touchWorkspaceConversation(client, ownerId, id);
    return true;
  });
}

export async function saveWorkspaceAnswer(ownerId: string, id: string, revision: number, text: string, sources: AnswerSource[], replyModel: ModelId | 'local') {
  const { available } = await workspaceAnalyticsSchema();
  return workspaceTransaction(async (client) => {
    const current = await lockConversation(client, ownerId, id);
    if (current.mode !== 'ai' || current.revision !== revision) return false;
    const saved = await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, sources${available ? ', reply_model' : ''})
       SELECT $3::uuid, $1, $2::uuid, 'ai', $4, $5::jsonb${available ? ', $6' : ''} WHERE ${activeWorkspace}`,
      [ownerId, id, randomUUID(), text, JSON.stringify(sources), ...(available ? [replyModel] : [])],
    );
    if (!saved.rowCount) return false;
    await touchWorkspaceConversation(client, ownerId, id);
    return true;
  });
}

export async function updateWorkspaceConversationTitle(ownerId: string, id: string, expectedTitle: string, title: string) {
  const { rows: [conversation] } = await workspacePool().query<WorkspaceConversationUpdate>(
    `UPDATE workspace_conversation SET title = $4,
       updated_at = GREATEST(updated_at + interval '1 millisecond', clock_timestamp())
     WHERE workspace_id = $1 AND id = $2 AND title = $3 AND ${activeWorkspace}
     RETURNING ${conversationColumns}`,
    [ownerId, id, expectedTitle, title],
  );
  return conversation;
}
