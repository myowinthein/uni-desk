import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import type { AnswerSource, SessionMode } from '@/lib/types';
import { workspacePool, workspaceTransaction } from './db';
import { WorkspaceError } from './http';
import type { WorkspaceConversation, WorkspaceMessage, WorkspaceThread } from './contracts';

type Action = 'request' | 'join' | 'leave' | 'end';
const maxConversations = 40;
const maxMessages = 160;

const conversationColumns = 'id, title, mode, updated_at AS "updatedAt"';

export async function createWorkspaceConversation(ownerId: string) {
  return workspaceTransaction(async (client) => {
    const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [ownerId]);
    if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
    const count = await client.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM workspace_conversation WHERE workspace_id = $1',
      [ownerId],
    );
    if (count.rows[0].total >= maxConversations) throw new WorkspaceError('This workspace has reached its conversation limit.', 409);
    const { rows: [conversation] } = await client.query<WorkspaceConversation>(
      `INSERT INTO workspace_conversation (id, workspace_id, title)
       VALUES ($1, $2, 'New conversation') RETURNING ${conversationColumns}`,
      [randomUUID(), ownerId],
    );
    return conversation;
  });
}

export async function getWorkspaceThread(ownerId: string, id: string): Promise<WorkspaceThread> {
  const { rows: [thread] } = await workspacePool().query<WorkspaceConversation & { messages: WorkspaceMessage[] }>(
    `SELECT c.id, c.title, c.mode, c.updated_at AS "updatedAt",
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', m.id, 'role', m.role, 'text', m.body, 'timestamp', m.created_at,
          'clientMessageId', m.request_id, 'sources', m.sources
        ) ORDER BY m.position)
        FROM workspace_message m WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id
      ), '[]') AS messages
     FROM workspace_conversation c WHERE c.workspace_id = $1 AND c.id = $2`,
    [ownerId, id],
  );
  if (!thread) throw new WorkspaceError('Conversation not found.', 404);
  const { messages, ...conversation } = thread;
  return { conversation, messages };
}

async function lockConversation(client: PoolClient, ownerId: string, id: string) {
  const { rows: [conversation] } = await client.query<{ mode: SessionMode; revision: number; title: string }>(
    'SELECT mode, revision, title FROM workspace_conversation WHERE workspace_id = $1 AND id = $2 FOR UPDATE',
    [ownerId, id],
  );
  if (!conversation) throw new WorkspaceError('Conversation not found.', 404);
  return conversation;
}

function nextMode(mode: SessionMode, action: Action): SessionMode {
  if (mode === 'ended') return mode;
  if (action === 'request' && mode === 'ai') return 'requested';
  if (action === 'join' && (mode === 'ai' || mode === 'requested')) return 'human';
  if (action === 'leave' && mode === 'human') return 'ai';
  if (action === 'end') return 'ended';
  return mode;
}

export async function changeWorkspaceMode(ownerId: string, id: string, action: Action) {
  return workspaceTransaction(async (client) => {
    const { mode } = await lockConversation(client, ownerId, id);
    const next = nextMode(mode, action);
    if (mode === next) return mode;
    await client.query(
      `UPDATE workspace_conversation SET mode = $3, revision = revision + 1, updated_at = now()
       WHERE workspace_id = $1 AND id = $2`,
      [ownerId, id, next],
    );
    if (next === 'human') await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'handoff')", [ownerId]);
    return next;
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
      throw new WorkspaceError(role === 'admin' ? 'Take over the conversation before replying.' : 'This conversation has ended.', 409);
    }

    const count = await client.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM workspace_message WHERE workspace_id = $1 AND conversation_id = $2',
      [ownerId, id],
    );
    if (count.rows[0].total >= maxMessages) throw new WorkspaceError('Start a new conversation to keep chatting.', 409);

    const generate = role === 'guest' && conversation.mode === 'ai';
    if (generate) {
      const limited = await checkGuestAiBudget(`workspace:${ownerId}`);
      if (limited) return { type: 'limit', response: limited } as const;
    }

    await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, request_id, role, body)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), ownerId, id, requestId, role, text],
    );
    const revision = conversation.revision + 1;
    await client.query(
      'UPDATE workspace_conversation SET title = $3, revision = $4, updated_at = now() WHERE workspace_id = $1 AND id = $2',
      [ownerId, id, conversation.title === 'New conversation' ? Array.from(text).slice(0, 72).join('') : conversation.title, revision],
    );
    if (role === 'guest') await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'guest_message')", [ownerId]);
    return generate ? { type: 'generate', revision } as const : { type: 'saved' } as const;
  });
}

export async function saveWorkspaceAnswer(ownerId: string, id: string, revision: number, text: string, sources: AnswerSource[]) {
  return workspaceTransaction(async (client) => {
    const current = await lockConversation(client, ownerId, id);
    if (current.mode !== 'ai' || current.revision !== revision) return false;
    await client.query(
      `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body, sources)
       VALUES ($1, $2, $3, 'ai', $4, $5)`,
      [randomUUID(), ownerId, id, text, JSON.stringify(sources)],
    );
    await client.query('UPDATE workspace_conversation SET updated_at = now() WHERE workspace_id = $1 AND id = $2', [ownerId, id]);
    return true;
  });
}
