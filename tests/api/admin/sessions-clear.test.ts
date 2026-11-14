import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth'

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule())

const mockPublishSessions = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/lib/pubsub', () => ({
  publishSessions: mockPublishSessions,
}))

const mocks = vi.hoisted(() => {
  const pipelineExec = vi.fn().mockResolvedValue([])
  const pipelineGet = vi.fn()
  const pipelineDel = vi.fn()
  const zrange = vi.fn()
  const get = vi.fn()
  return { pipelineExec, pipelineGet, pipelineDel, zrange, get }
})

vi.mock('@/lib/redis', () => ({
  redis: {
    zrange: mocks.zrange,
    get: mocks.get,
    pipeline: vi.fn(() => ({
      get: mocks.pipelineGet.mockReturnThis(),
      del: mocks.pipelineDel.mockReturnThis(),
      exec: mocks.pipelineExec,
    })),
  },
  sessionModeKey:    (id: string) => `session:${id}:mode`,
  sessionMessagesKey:(id: string) => `session:${id}:messages`,
  sessionMetaKey:    (id: string) => `session:${id}:meta`,
  guestSessionsKey:  (gid: string) => `guest:${gid}:sessions`,
  SESSIONS_ACTIVE_KEY: 'sessions:active',
}))

import { GET, POST } from '@/app/api/admin/sessions/clear/route'
import { verifyAdminToken } from '@/lib/admin-auth'
import { redis } from '@/lib/redis'
const mockVerify = vi.mocked(verifyAdminToken)

const makeReq = (method = 'GET') => new NextRequest('http://localhost/api/admin/sessions/clear', { method })

beforeEach(() => {
  vi.clearAllMocks()
  mockVerify.mockResolvedValue(true)
  mocks.pipelineGet.mockReturnThis()
  mocks.pipelineDel.mockReturnThis()
  mocks.pipelineExec.mockResolvedValue([])
})

describe('session clear authorization', () => {
  it.each([{ method: 'GET', handler: GET }, { method: 'POST', handler: POST }])(
    'rejects $method before any storage or publication',
    async ({ method, handler }) => {
      mockVerify.mockResolvedValue(false)
      const req = makeReq(method)
      const res = await handler(req)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: 'Unauthorized' })
      expect(mockVerify).toHaveBeenCalledExactlyOnceWith(req)
      expect(mocks.zrange).not.toHaveBeenCalled()
      expect(mocks.get).not.toHaveBeenCalled()
      expect(redis.pipeline).not.toHaveBeenCalled()
      expect(mockPublishSessions).not.toHaveBeenCalled()
    },
  )
})

describe('GET /api/admin/sessions/clear — mode counts', () => {
  it('counts null mode as ai', async () => {
    mocks.zrange.mockResolvedValue(['s1'])
    mocks.pipelineExec.mockResolvedValue([null])
    const res = await GET(makeReq())
    const body = await res.json()
    expect(body.ai).toBe(1)
    expect(body.human).toBe(0)
  })

  it('counts "ai" mode as ai', async () => {
    mocks.zrange.mockResolvedValue(['s1'])
    mocks.pipelineExec.mockResolvedValue(['ai'])
    const res = await GET(makeReq())
    const body = await res.json()
    expect(body.ai).toBe(1)
    expect(body.human).toBe(0)
  })

  it('counts "requested" mode as human', async () => {
    mocks.zrange.mockResolvedValue(['s1'])
    mocks.pipelineExec.mockResolvedValue(['requested'])
    const res = await GET(makeReq())
    const body = await res.json()
    expect(body.human).toBe(1)
    expect(body.ai).toBe(0)
  })

  it('counts "human" mode as human', async () => {
    mocks.zrange.mockResolvedValue(['s1'])
    mocks.pipelineExec.mockResolvedValue(['human'])
    const res = await GET(makeReq())
    const body = await res.json()
    expect(body.human).toBe(1)
    expect(body.ai).toBe(0)
  })

  it('totals correctly with mixed modes', async () => {
    mocks.zrange.mockResolvedValue(['s1', 's2', 's3', 's4'])
    mocks.pipelineExec.mockResolvedValue([null, 'ai', 'requested', 'human'])
    const res = await GET(makeReq())
    const body = await res.json()
    expect(body.total).toBe(4)
    expect(body.ai).toBe(2)
    expect(body.human).toBe(2)
  })
})

describe('POST /api/admin/sessions/clear — session clearing', () => {
  it('returns cleared: 0 when no sessions exist', async () => {
    mocks.zrange.mockResolvedValue([])
    const res = await POST(makeReq('POST'))
    const body = await res.json()
    expect(body.cleared).toBe(0)
    expect(redis.pipeline).not.toHaveBeenCalled()
    expect(mockPublishSessions).not.toHaveBeenCalled()
  })

  it('returns the number of cleared sessions', async () => {
    mocks.zrange.mockResolvedValue(['s1', 's2'])
    mocks.pipelineExec
      .mockResolvedValueOnce([{ guestId: 'g1' }, { guestId: 'g2' }]) // meta pipeline
      .mockResolvedValueOnce([]) // del pipeline
    const res = await POST(makeReq('POST'))
    const body = await res.json()
    expect(body.cleared).toBe(2)
  })

  it('deduplicates guestIds so each guest key is only deleted once', async () => {
    mocks.zrange.mockResolvedValue(['s1', 's2', 's3'])
    let completeDeletion!: (value: unknown[]) => void
    const deletion = new Promise<unknown[]>((resolve) => { completeDeletion = resolve })
    mocks.pipelineExec
      .mockResolvedValueOnce([{ guestId: 'g1' }, { guestId: 'g1' }, { guestId: 'g2' }])
      .mockReturnValueOnce(deletion)
    const pending = POST(makeReq('POST'))
    await vi.waitFor(() => expect(mocks.pipelineExec).toHaveBeenCalledTimes(2))
    expect(mockPublishSessions).not.toHaveBeenCalled()
    const expectedKeys = [
      'session:s1:messages', 'session:s1:mode', 'session:s1:meta',
      'session:s2:messages', 'session:s2:mode', 'session:s2:meta',
      'session:s3:messages', 'session:s3:mode', 'session:s3:meta',
      'sessions:active', 'guest:g1:sessions', 'guest:g2:sessions',
    ]
    expect(mocks.pipelineDel.mock.calls.map(([key]) => key).sort()).toEqual(expectedKeys.sort())
    expect(mocks.pipelineGet.mock.calls.map(([key]) => key))
      .toEqual(['session:s1:meta', 'session:s2:meta', 'session:s3:meta'])
    completeDeletion([])
    const res = await pending
    expect(await res.json()).toEqual({ cleared: 3 })
    expect(mockPublishSessions).toHaveBeenCalledOnce()
  })
})
