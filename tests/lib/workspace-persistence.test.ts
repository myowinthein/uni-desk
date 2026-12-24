import { createHash, randomUUID } from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { workspaceModelState } from '@/lib/workspace/model';
import { getWorkspaceThread } from '@/lib/workspace/conversations';
import { getWorkspaceRoster, listWorkspaceConversations } from '@/lib/workspace/data';
import { saveWorkspaceStudent, removeWorkspaceStudent } from '@/lib/workspace/students';
import { extendTemporaryWorkspace, TEMPORARY_COOKIE } from '@/lib/workspace/temporary';
import { applyMigrations, readMigrations } from '../../scripts/db-migrations.mjs';

const driver = vi.hoisted(() => ({ pool: vi.fn(), transaction: vi.fn() }));

vi.mock('@/lib/workspace/db', () => ({
  workspacePool: driver.pool,
  workspaceTransaction: driver.transaction,
}));

const db = new PGlite();

function workspaceClient(client: Pick<Transaction, 'query'>) {
  return {
    async query<Row>(sql: string, values?: unknown[]) {
      const result = await client.query<Row>(sql, values);
      return { rows: result.rows, rowCount: result.rowCount ?? result.affectedRows ?? result.rows.length };
    },
  };
}

beforeAll(async () => {
  const pending = await readMigrations();
  await db.transaction(client => applyMigrations(client, { adopted: [], pending, hasHistory: false }));
  driver.pool.mockReturnValue(workspaceClient(db));
  driver.transaction.mockImplementation((work: (client: ReturnType<typeof workspaceClient>) => Promise<unknown>) =>
    db.transaction(client => work(workspaceClient(client))),
  );
});

afterAll(() => db.close());

async function seedWorkspace(owner: string, name = 'Jamie Chen') {
  await db.query(
    `INSERT INTO workspace_auth_user (id, email, "emailVerified", "createdAt", "updatedAt")
     VALUES ($1, $2, false, now(), now())`,
    [owner, `${owner}@example.test`],
  );
  await db.query(
    `INSERT INTO workspace_profile (owner_id, display_name, student_name, student_program)
     VALUES ($1, 'Campus Demo', $2, 'Design')`, [owner, name],
  );
}

it('resolves saved workspace and chat Flash 3.8 preferences as Helium', async () => {
  const owner = 'model-upgrade-fixture';
  const chat = randomUUID();
  const retiredModel = 'gemini-3.8-flash';
  await seedWorkspace(owner);
  await db.query('UPDATE workspace_profile SET gemini_model = $2 WHERE owner_id = $1', [owner, retiredModel]);
  await db.query('INSERT INTO workspace_conversation (id, workspace_id, title, gemini_model) VALUES ($1, $2, $3, $4)',
    [chat, owner, 'Saved chat', retiredModel]);

  await expect(workspaceModelState(owner)).resolves.toMatchObject({ preferred: 'gemini-helium' });
  await expect(listWorkspaceConversations(owner)).resolves.toMatchObject([{ id: chat, geminiModel: 'gemini-helium' }]);
  await expect(getWorkspaceThread(owner, chat)).resolves.toMatchObject({ conversation: { geminiModel: 'gemini-helium' } });
});

it('extends once for a repeated expiry and caps fresh extensions at four hours', async () => {
  const owner = 'expiry-fixture';
  const token = 'w'.repeat(43);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const headers = new Headers({ cookie: `${TEMPORARY_COOKIE}=${token}` });
  await seedWorkspace(owner);
  const { rows: [session] } = await db.query<{ created_at: Date; expires_at: Date }>(
    `INSERT INTO workspace_temporary_session (owner_id, token_hash, created_at, expires_at, max_expires_at)
     SELECT $1, $2, started, started + interval '1 hour', started + interval '4 hours'
     FROM (SELECT date_trunc('milliseconds', now()) AS started) AS clock
     RETURNING created_at, expires_at`, [owner, tokenHash],
  );
  const expiryAt = (hours: number) => new Date(session.created_at.getTime() + hours * 60 * 60 * 1000);
  const originalExpiry = session.expires_at.toISOString();

  await expect(extendTemporaryWorkspace(headers, owner, originalExpiry))
    .resolves.toMatchObject({ expiresAt: expiryAt(2), alreadyExtended: false });
  await expect(extendTemporaryWorkspace(headers, owner, originalExpiry))
    .resolves.toMatchObject({ expiresAt: expiryAt(2), alreadyExtended: true });
  await expect(extendTemporaryWorkspace(headers, owner, expiryAt(2).toISOString()))
    .resolves.toMatchObject({ expiresAt: expiryAt(3), alreadyExtended: false });
  await expect(extendTemporaryWorkspace(headers, owner, expiryAt(3).toISOString()))
    .resolves.toMatchObject({ expiresAt: expiryAt(4), maxExpiresAt: expiryAt(4), alreadyExtended: false });
  await expect(extendTemporaryWorkspace(headers, owner, expiryAt(4).toISOString())).resolves.toBeNull();
});

it('keeps student names unique within a workspace and rejects a fourth student', async () => {
  const owner = 'roster-fixture';
  const other = 'other-roster-fixture';
  await seedWorkspace(owner);
  await seedWorkspace(other);
  await expect(saveWorkspaceStudent(owner, { name: 'jamie chen', program: 'History' }))
    .rejects.toMatchObject({ status: 409, message: 'Use a different name for this demo student.' });

  const details = { name: 'Morgan Reed', program: 'History' };
  const second = await saveWorkspaceStudent(owner, details);
  const third = await saveWorkspaceStudent(owner, { name: 'Riley Shaw', program: 'Computing' });
  await expect(saveWorkspaceStudent(owner, { name: 'Sam Kim', program: 'Design' }))
    .rejects.toMatchObject({ status: 409, message: 'This workspace can hold up to 3 students.' });
  await expect(saveWorkspaceStudent(other, details)).resolves.toMatchObject(details);

  const { students } = await getWorkspaceRoster(owner);
  expect(students.map(student => student.id)).toEqual(['primary', second.id, third.id]);
});

it('deletes the removed students’ chats and preserves the promoted student’s chat history', async () => {
  const owner = 'promotion-fixture';
  await seedWorkspace(owner);
  const { student: primary } = await getWorkspaceRoster(owner);
  const promoted = await saveWorkspaceStudent(owner, { name: 'Morgan Reed', program: 'History' });
  const removed = await saveWorkspaceStudent(owner, { name: 'Riley Shaw', program: 'Computing' });
  const originalChat = randomUUID();
  await db.query('INSERT INTO workspace_conversation (id, workspace_id, title) VALUES ($1, $2, $3)',
    [originalChat, owner, 'Original chat']);
  const [promotedChat] = await listWorkspaceConversations(owner, promoted.id);
  const [removedChat] = await listWorkspaceConversations(owner, removed.id);
  await db.query(
    `INSERT INTO workspace_message (id, workspace_id, conversation_id, role, body)
     SELECT gen_random_uuid(), workspace_id, id, 'guest', 'When do applications close?'
     FROM workspace_conversation WHERE workspace_id = $1`, [owner],
  );

  await removeWorkspaceStudent(owner, removed.id);
  expect(await listWorkspaceConversations(owner, removed.id)).toEqual([]);
  expect((await db.query('SELECT 1 FROM workspace_message WHERE conversation_id = $1', [removedChat.id])).rows).toEqual([]);
  expect(await listWorkspaceConversations(owner, primary.id)).toEqual([
    expect.objectContaining({ id: originalChat, messageCount: 1 }),
  ]);

  await expect(removeWorkspaceStudent(owner, primary.id)).resolves.toEqual(promoted);
  await expect(getWorkspaceRoster(owner)).resolves.toMatchObject({ student: promoted, students: [promoted] });
  expect(await listWorkspaceConversations(owner)).toEqual([
    expect.objectContaining({ id: promotedChat.id, studentId: promoted.id, messageCount: 1, preview: 'When do applications close?' }),
  ]);
  await expect(removeWorkspaceStudent(owner, promoted.id))
    .rejects.toMatchObject({ status: 409, message: 'Keep at least one student in the workspace.' });
});
