import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth'

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule())
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  del: vi.fn(),
  deleteVectors: vi.fn(),
}))
vi.mock('@/lib/redis', () => ({
  redis: { get: mocks.get, del: mocks.del },
  SOURCES_KEY: 'sources:list',
}))
vi.mock('@/lib/vector', () => ({ deleteSourceVectors: mocks.deleteVectors }))

import { verifyAdminToken } from '@/lib/admin-auth'
import { GET, POST } from '@/app/api/admin/sources/clear/route'

const mockVerify = vi.mocked(verifyAdminToken)
const makeReq = (method = 'GET') => new NextRequest('http://localhost/api/admin/sources/clear', { method })
const sources = [
  { id: 'source-a', filename: 'a.csv', rowCount: 9, chunkCount: 2, uploadedAt: '2026-01-01T00:00:00Z' },
  { id: 'source-b', filename: 'b.csv', rowCount: 14, chunkCount: 3, uploadedAt: '2026-01-02T00:00:00Z' },
]

beforeEach(() => {
  mockVerify.mockReset().mockResolvedValue(true)
  mocks.get.mockReset().mockResolvedValue(null)
  mocks.del.mockReset().mockResolvedValue(1)
  mocks.deleteVectors.mockReset().mockResolvedValue(undefined)
})

describe('source clear authorization', () => {
  it.each([{ method: 'GET', handler: GET }, { method: 'POST', handler: POST }])(
    'rejects $method before touching storage or vectors',
    async ({ method, handler }) => {
      mockVerify.mockResolvedValue(false)
      const req = makeReq(method)
      const res = await handler(req)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'Unauthorized' })
      expect(mockVerify).toHaveBeenCalledExactlyOnceWith(req)
      expect(mocks.get).not.toHaveBeenCalled()
      expect(mocks.del).not.toHaveBeenCalled()
      expect(mocks.deleteVectors).not.toHaveBeenCalled()
    },
  )
})

describe('GET /api/admin/sources/clear', () => {
  it.each([
    { label: 'missing', records: null, total: 0 },
    { label: 'empty', records: [], total: 0 },
    { label: 'populated', records: sources, total: 2 },
  ])('reports the $label source list without mutations', async ({ records, total }) => {
    mocks.get.mockResolvedValue(records)
    const res = await GET(makeReq())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ total })
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('sources:list')
    expect(mocks.del).not.toHaveBeenCalled()
    expect(mocks.deleteVectors).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/sources/clear', () => {
  it.each([
    { label: 'missing', records: null },
    { label: 'empty', records: [] },
  ])('does not mutate a $label source list', async ({ records }) => {
    mocks.get.mockResolvedValue(records)
    const res = await POST(makeReq('POST'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ cleared: 0 })
    expect(mocks.del).not.toHaveBeenCalled()
    expect(mocks.deleteVectors).not.toHaveBeenCalled()
  })

  it('clears only the registered source list and each exact source chunk set', async () => {
    mocks.get.mockResolvedValue(sources)
    const req = makeReq('POST')
    const res = await POST(req)
    expect(mockVerify).toHaveBeenCalledExactlyOnceWith(req)
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('sources:list')
    expect(mocks.del).toHaveBeenCalledExactlyOnceWith('sources:list')
    expect(mocks.deleteVectors.mock.calls).toEqual([['source-a', 2], ['source-b', 3]])
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ cleared: 2 })
  })
})
