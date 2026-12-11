import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { escapeLiteral } from 'pg';

export class SetupError extends Error {}

/** @typedef {{name: string, version: number, checksum: string, sql: string}} Migration */

const directory = new URL('../db/', import.meta.url);

// Only these versions predate the migration history. Match their schema objects
// before recording them, and never claim that an edited SQL file was applied.
const legacyMigrations = [
  ['001-demo-workspaces.sql', '7553ea8c38f0e9c299e7a320250f7d078fd53f6feecd0786985f35166b9f7000', [
    'table:workspace_auth_user', 'table:workspace_auth_session', 'table:workspace_auth_account',
    'table:workspace_auth_verification', 'table:workspace_auth_rate_limit', 'table:workspace_mail_limit',
    'table:workspace_profile', 'table:workspace_conversation', 'table:workspace_message',
    'table:workspace_source', 'table:workspace_source_row', 'table:workspace_activity',
    'index:workspace_auth_session_user', 'index:workspace_auth_account_user', 'index:workspace_conversation_recent',
    'index:workspace_message_history', 'index:workspace_row_source', 'index:workspace_row_search',
    'index:workspace_activity_recent',
  ]],
  ['002-temporary-workspaces.sql', 'e931a0a13331f832af6169ce2edc74841234dff1e99638eac540a60e33c3ccb8', [
    'table:workspace_temporary_session', 'index:workspace_temporary_expiry',
  ]],
  ['003-workspace-preferences.sql', 'afd22c6216d2ed7c65be2bb8c9ee4384eb20dc4f9b17e6ce24558d73ba99339e', [
    'column:workspace_profile.gemini_model', 'column:workspace_profile.student_name', 'column:workspace_profile.student_program',
  ]],
  ['004-workspace-conversation-model.sql', 'a745b6208ab8be218835c10c5dd7edab333e25406866517dc56db9c01ddb2cde', [
    'column:workspace_conversation.gemini_model',
  ]],
  ['005-workspace-students.sql', '578687aa26005148cdf77691a66a095be9c3bb3e332a93773148121b6272b7a6', [
    'table:workspace_additional_student', 'column:workspace_conversation.student_id',
    'constraint:workspace_conversation.workspace_conversation_student',
  ]],
  ['006-workspace-source-controls.sql', 'e51d857b106eb27c250b45d7ef541c2d7d95a32538b05f68c97da18960ee0da7', [
    'column:workspace_source.enabled', 'column:workspace_source.inherited',
  ]],
  ['007-super-admin.sql', 'a06402b007f574643a09a4510d4ab057246232629ee220d26d6267009a2c5445', [
    'table:super_admins', 'table:super_admin_passkeys', 'index:super_admin_passkeys_account',
  ]],
  ['008-super-admin-sessions.sql', '665ab973f79eb18cbc251769dd4f6bb18c4f662926ad719aafc9053e54646181', [
    'column:super_admins.session_version',
  ]],
  ['009-workspace-handoff-requests.sql', 'f7f4031495580c7d5fffc3d9a709e2bc07bfb0722e1042e12bdf4817126cc77c', [
    'column:workspace_conversation.staff_requested_at',
  ]],
  ['010-workspace-dashboard.sql', 'ea3fa85a763499577139b84453acc5a67cc5ff5719af112a1aa7522480919a3b', [
    'column:workspace_source.original_size_bytes', 'column:workspace_message.reply_model',
    'column:workspace_temporary_session.extended_at', 'table:workspace_gemini_usage',
    'index:workspace_gemini_usage_workspace',
  ]],
  ['011-workspace-vector-jobs.sql', '5089234fe0840c62f1d54e853253ed65924412de10084dbe8d028fcfacefa6ac', [
    'table:workspace_vector_job', 'index:workspace_vector_job_due', 'index:workspace_vector_job_owner',
  ]],
];

export async function readMigrations() {
  const entries = await readdir(directory, { withFileTypes: true });
  const migrations = [];
  const versions = new Set();
  for (const entry of entries) {
    if (!entry.name.endsWith('.sql')) continue;
    const match = /^(\d{3,})-[a-z][a-z0-9-]*\.sql$/.exec(entry.name);
    const version = Number(match?.[1]);
    if (!entry.isFile() || !Number.isSafeInteger(version) || versions.has(version)) {
      throw new SetupError('The db directory contains an invalid or duplicate migration filename.');
    }
    versions.add(version);
    const source = await readFile(new URL(entry.name, directory), 'utf8');
    const checksum = createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex');
    // Older files are also runnable on their own. Let the runner own the transaction here.
    const sql = source.trim().replace(/^BEGIN;\s*([\s\S]*?)\s*COMMIT;$/i, '$1');
    if (!sql) throw new SetupError(`Migration ${entry.name} is empty.`);
    migrations.push({ name: entry.name, version, checksum, sql });
  }
  const names = new Set(migrations.map(migration => migration.name));
  if (legacyMigrations.some(([name]) => !names.has(name))) {
    throw new SetupError('The db directory is missing historical migration files.');
  }
  return migrations.sort((a, b) => a.version - b.version);
}

async function schemaMarkers(client) {
  const { rows } = await client.query(`
    WITH relations AS (
      SELECT cls.oid, cls.relname, cls.relkind
      FROM pg_class cls JOIN pg_namespace ns ON ns.oid = cls.relnamespace
      WHERE ns.nspname = 'public'
    )
    SELECT 'table:' || relname AS marker FROM relations WHERE relkind IN ('r', 'p')
    UNION ALL
    SELECT 'index:' || rel.relname FROM relations rel
      JOIN pg_index idx ON idx.indexrelid = rel.oid WHERE idx.indisvalid
    UNION ALL
    SELECT 'column:' || rel.relname || '.' || attr.attname FROM relations rel
      JOIN pg_attribute attr ON attr.attrelid = rel.oid
      WHERE rel.relkind IN ('r', 'p') AND attr.attnum > 0 AND NOT attr.attisdropped
    UNION ALL
    SELECT 'constraint:' || rel.relname || '.' || con.conname FROM relations rel
      JOIN pg_constraint con ON con.conrelid = rel.oid WHERE con.convalidated
  `);
  return new Set(rows.map(row => row.marker));
}

/** @param {Set<string>} markers @param {Map<string, Migration>} migrations */
function legacyHistory(markers, migrations) {
  const adopted = [];
  const absentTracks = new Set();
  for (const [name, checksum, expected] of legacyMigrations) {
    const found = expected.filter(marker => markers.has(marker)).length;
    const track = /^00[78]-/.test(name) ? 'admin' : 'workspace';
    if (!found) {
      absentTracks.add(track);
      continue;
    }
    if (found !== expected.length || absentTracks.has(track)) {
      throw new SetupError(`Existing schema is incomplete or out of order at ${name}. Review it before running setup.`);
    }
    const migration = migrations.get(name);
    if (migration?.checksum !== checksum) {
      throw new SetupError(`Cannot verify existing migration ${name} against the SQL file in this checkout.`);
    }
    adopted.push(migration);
  }
  return adopted;
}

/** @param {{query: (sql: string) => Promise<{rows: Record<string, string>[]}>}} client @param {Migration[]} migrations */
export async function migrationPlan(client, migrations) {
  const byName = new Map(migrations.map(migration => [migration.name, migration]));
  const markers = await schemaMarkers(client);
  const hasHistory = markers.has('table:uni_desk_migrations');
  const adopted = hasHistory ? [] : legacyHistory(markers, byName);
  const recorded = new Set(adopted.map(migration => migration.name));
  if (hasHistory) {
    const { rows } = await client.query('SELECT name, checksum FROM public.uni_desk_migrations');
    for (const row of rows) {
      if (byName.get(row.name)?.checksum !== row.checksum) {
        throw new SetupError('Migration history differs from this checkout. Use the matching migration files before continuing.');
      }
      recorded.add(row.name);
    }
  }
  return {
    adopted,
    pending: migrations.filter(migration => !recorded.has(migration.name)),
    hasAdminTable: markers.has('table:super_admins'),
    hasHistory,
  };
}

export async function applyMigrations(client, { adopted, pending, hasHistory }) {
  if (!hasHistory) {
    await client.query(`
      CREATE TABLE public.uni_desk_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        adopted boolean NOT NULL,
        recorded_at timestamptz NOT NULL DEFAULT now()
      )
    `);
  }
  for (const migration of [...adopted, ...pending]) {
    const existing = adopted.includes(migration);
    try {
      // Running inside DO keeps migration SQL from committing the outer transaction.
      if (!existing) await client.query('DO ' + escapeLiteral('BEGIN EXECUTE ' + escapeLiteral(migration.sql) + '; END'));
      await client.query(
        'INSERT INTO public.uni_desk_migrations (name, checksum, adopted) VALUES ($1, $2, $3)',
        [migration.name, migration.checksum, existing],
      );
    } catch (error) {
      const code = /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? ` (PostgreSQL ${error.code})` : '';
      throw new SetupError(`Migration ${migration.name} did not complete${code}.`);
    }
  }
}
