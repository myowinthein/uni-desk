import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeAdminReq } from '@/tests/helpers/make-admin-req'

const mockGet = vi.hoisted(() => vi.fn())
const mockQuery = vi.hoisted(() => vi.fn())

vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: mockQuery }) }))

vi.mock('next/headers', () => ({
  cookies: () => ({ get: (name: string) => name === 'admin_token' ? { value: 'expired-token' } : undefined }),
}))

vi.mock('@/lib/redis', async () => {
  const actual = await vi.importActual<typeof import('@/lib/redis')>('@/lib/redis')
  return {
    redis: { get: mockGet },
    adminSessionKey: actual.adminSessionKey,
  }
})

import { verifyAdminToken } from '@/lib/admin-auth'
import AdminLayout from '@/app/admin/layout'
import { SessionUnavailable } from '@/app/workspace/session-unavailable'
import { RedisServiceError } from '@/lib/redis-error'

const makeReq = (cookie?: string) => makeAdminReq('/api/admin/test', cookie)
const adminId = '7e0f87d5-11c4-4f38-b64f-cdd75d12acc1'

beforeEach(() => {
  mockGet.mockReset()
  mockQuery.mockReset()
  mockQuery.mockResolvedValue({ rows: [{ id: adminId, username: 'admin', sessionVersion: 0 }] })
})

describe('verifyAdminToken', () => {
  it('returns false when no admin_token cookie is present', async () => {
    const req = makeReq()
    expect(await verifyAdminToken(req)).toBe(false)
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('returns true when token maps to a username in Redis', async () => {
    mockGet.mockResolvedValue('admin')
    const req = makeReq('valid-token-abc')
    expect(await verifyAdminToken(req)).toBe(true)
    expect(mockGet).toHaveBeenCalledWith('admin:session:valid-token-abc')
  })

  it('returns false when token is not in Redis (null)', async () => {
    mockGet.mockResolvedValue(null)
    const req = makeReq('expired-token')
    expect(await verifyAdminToken(req)).toBe(false)
  })

  it('rejects an existing Redis session when its database account is disabled or removed', async () => {
    mockGet.mockResolvedValue('admin')
    mockQuery.mockResolvedValue({ rows: [] })
    expect(await verifyAdminToken(makeReq('valid-token-abc'))).toBe(false)
  })

  it('fails closed when the account database is unavailable', async () => {
    mockGet.mockResolvedValue('admin')
    mockQuery.mockRejectedValue(new Error('Offline'))
    expect(await verifyAdminToken(makeReq('valid-token-abc'))).toBe(false)
  })

  it('rejects legacy username-only sessions after sign out other sessions', async () => {
    mockGet.mockResolvedValue('admin')
    mockQuery.mockResolvedValue({ rows: [{ id: adminId, username: 'admin', sessionVersion: 1 }] })
    expect(await verifyAdminToken(makeReq('old-token'))).toBe(false)
  })

  it('keeps only sessions carrying the current account version', async () => {
    mockQuery.mockResolvedValue({ rows: [{ id: adminId, username: 'new-admin', sessionVersion: 2 }] })
    mockGet.mockResolvedValue({ adminId, username: 'admin', version: 2 })
    expect(await verifyAdminToken(makeReq('current-token'))).toBe(true)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('AND id = $1'), [adminId])
    mockGet.mockResolvedValue({ adminId, username: 'admin', version: 1 })
    expect(await verifyAdminToken(makeReq('other-token'))).toBe(false)
    mockGet.mockResolvedValue({ adminId: '7e0f87d5-11c4-4f38-b64f-cdd75d12acc2', username: 'admin', version: 2 })
    expect(await verifyAdminToken(makeReq('mismatched-token'))).toBe(false)
  })
})

it('redirects before rendering the admin shell when the cookie outlives its Redis session', async () => {
  mockGet.mockResolvedValue(null)
  await expect(AdminLayout({ children: 'Protected admin content' })).rejects.toMatchObject({
    digest: expect.stringContaining('/admin/login'),
  })
})

it('renders the recovery screen during a Redis outage without loading protected admin content', async () => {
  mockGet.mockRejectedValue(new RedisServiceError('temporary'))
  const view = await AdminLayout({ children: 'Protected admin content' })
  expect(view.type).toBe(SessionUnavailable)
  expect(mockQuery).not.toHaveBeenCalled()
})
