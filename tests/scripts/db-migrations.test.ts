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
