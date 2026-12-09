import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'
import { argon2id, hash, verify } from 'argon2'

const mockSet = vi.hoisted(() => vi.fn().mockResolvedValue('OK'))
const mockEval = vi.hoisted(() => vi.fn())
const mockQuery = vi.hoisted(() => vi.fn())

vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: mockQuery }) }))

vi.mock('@/lib/redis', () => ({
  redis: { set: mockSet, eval: mockEval },
  adminSessionKey: (token: string) => `admin:session:${token}`,
}))

import { POST } from '@/app/api/admin/login/route'

function makeReq(body: unknown) {
  return new NextRequest('http://localhost/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const legacyHash = createHash('sha256').update('password').digest('hex')
const adminId = '7e0f87d5-11c4-4f38-b64f-cdd75d12acc1'

beforeEach(() => {
  mockSet.mockReset()
  mockEval.mockReset().mockResolvedValue(0)
  mockQuery.mockReset()
  mockQuery.mockImplementation(async (sql: string, values: unknown[]) => sql.startsWith('SELECT')
    ? { rows: values[0] === 'admin' ? [{ id: adminId, username: 'admin', password_hash: legacyHash, sessionVersion: 0 }] : [] }
    : { rowCount: 1 })
})

describe('POST /api/admin/login', () => {
  it('returns a recoverable error without a cookie when PostgreSQL is unavailable', async () => {
    mockQuery.mockRejectedValueOnce(new Error('Database offline'))
    const res = await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(res.status).toBe(503)
    expect((await res.json()).error).toContain('temporarily unavailable')
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(mockSet).not.toHaveBeenCalled()
    expect(mockEval).toHaveBeenCalledTimes(2)
  })

  it('returns a retry delay and skips credential verification when the attempt budget is exhausted', async () => {
    mockEval.mockResolvedValue(1)
    const res = await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(mockQuery).not.toHaveBeenCalled()
    expect(mockSet).not.toHaveBeenCalled()
  })

  it('returns 400 for a malformed JSON body', async () => {
    const req = new NextRequest('http://localhost/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not valid json',
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
  })

  it('returns 401 when username is not a string', async () => {
    const res = await POST(makeReq({ username: 123, password: 'password' }))
    expect(res.status).toBe(401)
  })

  it('returns 401 when password is not a string', async () => {
    const res = await POST(makeReq({ username: 'admin', password: 123 }))
    expect(res.status).toBe(401)
  })

  it('returns 401 when password is missing entirely', async () => {
    const res = await POST(makeReq({ username: 'admin' }))
    expect(res.status).toBe(401)
  })

  it('returns 401 for wrong username', async () => {
    const res = await POST(makeReq({ username: 'wrong', password: 'password' }))
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Invalid credentials')
    expect(mockEval).toHaveBeenCalledTimes(1)
  })

  it('returns 401 for wrong password', async () => {
    const res = await POST(makeReq({ username: 'admin', password: 'wrongpassword' }))
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Invalid credentials')
  })

  it('returns 200 and sets cookie for correct credentials', async () => {
    mockSet.mockResolvedValue('OK')
    const res = await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toContain('admin_token=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie?.toLowerCase()).toContain('samesite=lax')
    expect(setCookie).toContain('Path=/')
    expect(setCookie?.toLowerCase()).toContain('max-age=86400')
    const [, keys] = mockEval.mock.calls[0]
    expect(mockEval).toHaveBeenLastCalledWith(expect.stringContaining('DECR'), keys, [])
  })

  it('stores the token in Redis with 24h expiry on success', async () => {
    await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(mockSet).toHaveBeenCalledOnce()
    const [, , opts] = mockSet.mock.calls[0]
    expect(opts).toMatchObject({ ex: 86400 })
    expect(mockSet.mock.calls[0][1]).toEqual({ adminId, username: 'admin', version: 0 })
  })

  it('upgrades a migrated SHA-256 hash to salted Argon2id without changing the password', async () => {
    const res = await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(res.status).toBe(200)
    const [, [upgraded, id, original]] = mockQuery.mock.calls.find(([sql]) => sql.includes('SET password_hash'))!
    expect(upgraded).toMatch(/^\$argon2id\$/)
    expect(await verify(upgraded, 'password')).toBe(true)
    expect(await verify(upgraded, 'wrongpassword')).toBe(false)
    expect(id).toBe(adminId)
    expect(original).toBe(legacyHash)
  })

  it('verifies Argon2id credentials on subsequent logins', async () => {
    const stored = await hash('password', { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })
    mockQuery.mockResolvedValueOnce({ rows: [{ id: adminId, username: 'admin', password_hash: stored, sessionVersion: 0 }] })
    expect((await POST(makeReq({ username: 'admin', password: 'password' }))).status).toBe(200)
    expect(mockQuery.mock.calls.some(([sql]) => sql.includes('SET password_hash'))).toBe(false)
    mockQuery.mockResolvedValueOnce({ rows: [{ id: adminId, username: 'admin', password_hash: stored, sessionVersion: 0 }] })
    expect((await POST(makeReq({ username: 'admin', password: 'wrongpassword' }))).status).toBe(401)
    expect(mockSet).toHaveBeenCalledOnce()
  })

  it('rejects a login when the password changed while its old hash was being verified', async () => {
    mockQuery.mockImplementation(async (sql: string) => sql.startsWith('SELECT')
      ? { rows: [{ id: adminId, username: 'admin', password_hash: legacyHash, sessionVersion: 0 }] }
      : { rowCount: 0 })
    const res = await POST(makeReq({ username: 'admin', password: 'password' }))
    expect(res.status).toBe(401)
    expect(mockSet).not.toHaveBeenCalled()
  })

  it('does not fall back to stale environment credentials when the account is absent or disabled', async () => {
    vi.stubEnv('ADMIN_USERNAME', 'stale-admin')
    vi.stubEnv('ADMIN_PASSWORD_HASH', legacyHash)
    mockQuery.mockResolvedValue({ rows: [] })
    try {
      expect((await POST(makeReq({ username: 'stale-admin', password: 'password' }))).status).toBe(401)
      expect(mockSet).not.toHaveBeenCalled()
    } finally { vi.unstubAllEnvs() }
  })
})
