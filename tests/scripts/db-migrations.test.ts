import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it, vi } from 'vitest'
import { applyMigrations, migrationPlan, readMigrations } from '../../scripts/db-migrations.mjs'

const adminSchema = [
  'table:super_admins', 'table:super_admin_passkeys', 'index:super_admin_passkeys_account',
  'column:super_admins.session_version',
]

function mockSchema(markers: string[]) {
  return { query: vi.fn().mockResolvedValueOnce({ rows: markers.map(marker => ({ marker })) }) }
}

describe('database setup migration planning', () => {
  it('discovers numbered SQL in order and removes the standalone transaction wrappers', async () => {
    const migrations = await readMigrations()
    expect(migrations.map(migration => migration.version)).toEqual(
      migrations.map(migration => migration.version).sort((a, b) => a - b),
    )
    expect(migrations[0].sql).toMatch(/^CREATE TABLE workspace_auth_user/)
    expect(migrations[0].sql).not.toMatch(/COMMIT;$/)
    expect(migrations.some(migration => migration.name === '011-workspace-vector-jobs.sql')).toBe(true)
  })

  it('adopts the independently installed Super Admin schema and leaves workspace migrations pending', async () => {
    const migrations = await readMigrations()
    const plan = await migrationPlan(mockSchema(adminSchema), migrations)
    expect(plan.adopted.map(migration => migration.version)).toEqual([7, 8])
    expect(plan.pending.map(migration => migration.version)).toContain(1)
    expect(plan.pending.map(migration => migration.version)).not.toContain(7)
  })

  it('stops at a partially installed schema instead of marking it applied', async () => {
    const migrations = await readMigrations()
    await expect(migrationPlan(mockSchema(['table:super_admins']), migrations)).rejects.toThrow(
      'Existing schema is incomplete or out of order at 007-super-admin.sql',
    )
  })

  it('refuses to adopt an edited copy of a historical migration', async () => {
    const migrations = (await readMigrations()).map(migration =>
      migration.version === 7 ? { ...migration, checksum: 'edited' } : migration,
    )
    await expect(migrationPlan(mockSchema(adminSchema), migrations)).rejects.toThrow(
      'Cannot verify existing migration 007-super-admin.sql',
    )
  })

  it('refuses a recorded checksum that does not match the checkout', async () => {
    const migrations = await readMigrations()
    const client = mockSchema(['table:uni_desk_migrations'])
    client.query.mockResolvedValueOnce({ rows: [{ name: migrations[0].name, checksum: 'edited' }] })
    await expect(migrationPlan(client, migrations)).rejects.toThrow('Migration history differs')
  })
})

describe('database setup migration application', () => {
  const adopted = { name: '001-existing.sql', version: 1, checksum: 'adopted-checksum', sql: 'SELECT 1' }
  const first = { name: '002-first.sql', version: 2, checksum: 'first-checksum', sql: 'SELECT 2' }
  const second = { name: '003-second.sql', version: 3, checksum: 'second-checksum', sql: 'SELECT 3' }
  const record = 'INSERT INTO public.uni_desk_migrations (name, checksum, adopted) VALUES ($1, $2, $3)'

  it('records adopted schema without executing it, then executes and records pending migrations in order', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] })

    await applyMigrations({ query }, { adopted: [adopted], pending: [first, second], hasHistory: false })

    expect(query.mock.calls).toEqual([
      [expect.stringContaining('CREATE TABLE public.uni_desk_migrations')],
      [record, [adopted.name, adopted.checksum, true]],
      [expect.stringMatching(/^DO .*SELECT 2/)],
      [record, [first.name, first.checksum, false]],
      [expect.stringMatching(/^DO .*SELECT 3/)],
      [record, [second.name, second.checksum, false]],
    ])
  })

  it('does not record a failed migration or run subsequent migrations', async () => {
    const query = vi.fn().mockRejectedValueOnce(Object.assign(new Error('Fixture statement failed'), { code: '23505' }))

    await expect(applyMigrations({ query }, { adopted: [], pending: [first, second], hasHistory: true }))
      .rejects.toThrow('Migration 002-first.sql did not complete (PostgreSQL 23505).')
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^DO .*SELECT 2/))
  })
})

it('upgrades an existing workspace without losing its chat or searchable source data', async () => {
  const db = new PGlite()
  try {
    const migrations = (await readMigrations()).filter(migration => migration.version <= 14)
    const previous = migrations.filter(migration => migration.version < 14)
    await db.transaction(client => applyMigrations(client, { adopted: [], pending: previous, hasHistory: false }))
    await db.exec(`
      INSERT INTO workspace_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt", image)
      VALUES ('fixture', 'Campus Demo', 'fixture@example.test', false, now(), now(), 'old-avatar');
      INSERT INTO workspace_profile (owner_id, display_name) VALUES ('fixture', 'Campus Demo');
      INSERT INTO workspace_conversation (id, workspace_id, title, guest_session_id)
      VALUES (gen_random_uuid(), 'fixture', 'Admissions', gen_random_uuid());
      INSERT INTO workspace_source (id, workspace_id, filename, sheets, row_count, enabled, inherited)
      VALUES ('0be8a616-9fe4-4b90-992c-671e33431357', 'fixture', 'Courses.csv', '[]', 1, false, true);
      INSERT INTO workspace_source_row (id, workspace_id, source_id, sheet, row_number, excerpt)
      VALUES (gen_random_uuid(), 'fixture', '0be8a616-9fe4-4b90-992c-671e33431357', '', 2, 'Computing');
    `)

    const plan = await migrationPlan(db, migrations)
    expect(plan.pending.map(migration => migration.version)).toEqual([14])
    await db.transaction(client => applyMigrations(client, plan))

    const { rows: obsolete } = await db.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND (table_name, column_name) IN (
        ('workspace_conversation', 'guest_session_id'), ('workspace_source', 'enabled'), ('workspace_auth_user', 'image')
      )
    `)
    expect(obsolete).toEqual([])
    const { rows: [relations] } = await db.query(`
      SELECT to_regclass('workspace_auth_rate_limit') AS rate_limit,
             to_regclass('workspace_row_search') AS search_index,
             to_regclass('workspace_auth_verification_identifier') AS verification_index
    `)
    expect(relations).toEqual({ rate_limit: null, search_index: null, verification_index: null })
    const { rows: evidence } = await db.query(`
      SELECT c.title, s.inherited, r.excerpt
      FROM workspace_conversation c
      JOIN workspace_source s ON s.workspace_id = c.workspace_id
      JOIN workspace_source_row r ON (r.workspace_id, r.source_id) = (s.workspace_id, s.id)
      WHERE c.workspace_id = 'fixture' AND 'computing' = ANY (tsvector_to_array(r.search))
    `)
    expect(evidence).toEqual([{ title: 'Admissions', inherited: true, excerpt: 'Computing' }])
    expect((await migrationPlan(db, migrations)).pending).toEqual([])
  } finally {
    await db.close()
  }
})

it('removes the implicit student details while preserving saved profiles', async () => {
  const db = new PGlite()
  try {
    const migrations = (await readMigrations()).filter(migration => migration.version <= 16)
    const previous = migrations.filter(migration => migration.version < 16)
    await db.transaction(client => applyMigrations(client, { adopted: [], pending: previous, hasHistory: false }))
    await db.exec(`
      INSERT INTO workspace_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
      VALUES ('fixture', 'Campus Demo', 'fixture@example.test', false, now(), now());
      INSERT INTO workspace_profile (owner_id, display_name) VALUES ('fixture', 'Campus Demo');
    `)

    const plan = await migrationPlan(db, migrations)
    expect(plan.pending.map(migration => migration.version)).toEqual([16])
    await db.transaction(client => applyMigrations(client, plan))

    const { rows: columns } = await db.query(`
      SELECT column_name, column_default, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'workspace_profile' AND column_name IN ('student_name', 'student_program')
      ORDER BY column_name
    `)
    expect(columns).toEqual([
      { column_name: 'student_name', column_default: null, is_nullable: 'NO' },
      { column_name: 'student_program', column_default: null, is_nullable: 'NO' },
    ])
    const { rows: profiles } = await db.query("SELECT student_name, student_program FROM workspace_profile WHERE owner_id = 'fixture'")
    expect(profiles).toEqual([{ student_name: 'Jamie Chen', student_program: 'Computer Science' }])
  } finally {
    await db.close()
  }
})

it('removes the unused account name and preserves the workspace organization and session', async () => {
  const db = new PGlite()
  try {
    const migrations = (await readMigrations()).filter(migration => migration.version <= 17)
    const previous = migrations.filter(migration => migration.version < 17)
    await db.transaction(client => applyMigrations(client, { adopted: [], pending: previous, hasHistory: false }))
    await db.exec(`
      INSERT INTO workspace_auth_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
      VALUES ('fixture', 'Old name', 'fixture@example.test', false, now(), now());
      INSERT INTO workspace_profile (owner_id, display_name, student_name, student_program)
      VALUES ('fixture', 'Current name', 'Sample student', 'Design');
      INSERT INTO workspace_temporary_session (owner_id, token_hash) VALUES ('fixture', 'fixture-session');
    `)

    const plan = await migrationPlan(db, migrations)
    expect(plan.pending.map(migration => migration.version)).toEqual([17])
    await db.transaction(client => applyMigrations(client, plan))

    const { rows: obsolete } = await db.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'workspace_auth_user' AND column_name = 'name'
    `)
    expect(obsolete).toEqual([])
    const { rows: profiles } = await db.query(`
      SELECT p.display_name, u.email
      FROM workspace_temporary_session s
      JOIN workspace_auth_user u ON u.id = s.owner_id
      JOIN workspace_profile p ON p.owner_id = s.owner_id
      WHERE s.token_hash = 'fixture-session'
    `)
    expect(profiles).toEqual([{ display_name: 'Current name', email: 'fixture@example.test' }])
  } finally {
    await db.close()
  }
})
