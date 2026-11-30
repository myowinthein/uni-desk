import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { guestCookie } from '@/tests/helpers/guest-cookie'

const redisMocks = vi.hoisted(() => ({
  set: vi.fn().mockResolvedValue('OK'),
  get: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/lib/redis', () => ({
  redis: {
    set: redisMocks.set,
    get: redisMocks.get,
  },
  sessionModeKey:    (id: string) => `session:${id}:mode`,
  sessionMessagesKey:(id: string) => `session:${id}:messages`,
  sessionMetaKey:    (id: string) => `session:${id}:meta`,
}))

vi.mock('@/lib/pubsub', () => ({
  publishSession:  vi.fn().mockResolvedValue(undefined),
  publishSessions: vi.fn().mockResolvedValue(undefined),
}))

import { POST } from '@/app/api/session/[id]/request-human/route'

const SESSION = '550e8400-e29b-41d4-a716-446655440000'

function makeReq(sessionId = SESSION) {
  return new NextRequest(`http://localhost/api/session/${sessionId}/request-human`, {
    method: 'POST',
    headers: { Cookie: guestCookie },
  })
}
function makeParams(id = SESSION) {
  return { params: { id } }
}

beforeEach(() => {
  vi.clearAllMocks()
  redisMocks.get.mockReset().mockResolvedValue(null)
})

describe('POST /api/session/[id]/request-human — input validation', () => {
  it('returns 400 for a non-UUID session id', async () => {
    const res = await POST(makeReq('sess-0001'), makeParams('sess-0001'))
    expect(res.status).toBe(400)
  })
})

const GUEST = '11111111-2222-3333-4444-555555555555'

function storedSession(mode: string | null) {
  redisMocks.get.mockImplementation(async (key: string) => {
    if (key.startsWith('guest:token:')) return GUEST
    if (key.endsWith(':meta')) return { guestId: GUEST }
    if (key.endsWith(':mode')) return mode
    return []
  })
}

it('cannot request staff for a conversation owned by someone else', async () => {
  redisMocks.get.mockResolvedValueOnce(GUEST).mockResolvedValueOnce({ guestId: 'another-owner' })
  const response = await POST(makeReq(), makeParams())
  expect(response.status).toBe(404)
  expect(redisMocks.set).not.toHaveBeenCalled()
})

it.each([null, 'ai'])('requests staff for the owner when the mode is %s', async (mode) => {
  storedSession(mode)
  const response = await POST(makeReq(), makeParams())
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(redisMocks.set).toHaveBeenCalledWith(`session:${SESSION}:mode`, 'requested')
})

it.each(['requested', 'human'])('keeps the existing %s conversation mode', async (mode) => {
  storedSession(mode)
  const response = await POST(makeReq(), makeParams())
  expect(response.status).toBe(200)
  expect(redisMocks.set).not.toHaveBeenCalled()
})
