import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { guestCookie } from '@/tests/helpers/guest-cookie'

const mockCreateChannelSSE = vi.hoisted(() => vi.fn().mockReturnValue(new Response('sse')))
const mockGet = vi.hoisted(() => vi.fn())
vi.mock('@/lib/sse', () => ({ createChannelSSE: mockCreateChannelSSE }))
vi.mock('@/lib/redis', () => ({
  redis: { get: mockGet },
  sessionMetaKey: (id: string) => `session:${id}:meta`,
}))

import { GET } from '@/app/api/session/[id]/stream/route'

const SESSION_ID = '550e8400-e29b-41d4-a716-446655440000'
const GUEST_ID = '11111111-2222-3333-4444-555555555555'
const url = `http://localhost/api/session/${SESSION_ID}/stream`

beforeEach(() => {
  mockCreateChannelSSE.mockClear()
  mockGet.mockReset()
})

describe('GET /api/session/[id]/stream', () => {
  it('opens the live subscription for the conversation owner', async () => {
    mockGet.mockResolvedValueOnce(GUEST_ID).mockResolvedValueOnce({ guestId: GUEST_ID })
    const req = new NextRequest(url, { headers: { Cookie: guestCookie } })
    const res = await GET(req, { params: { id: SESSION_ID } })
    expect(mockCreateChannelSSE).toHaveBeenCalledWith(`session:${SESSION_ID}:events`, req)
    expect(res).toBe(mockCreateChannelSSE.mock.results[0].value)
  })

  it('does not subscribe for a different browser or a caller without a cookie', async () => {
    mockGet.mockResolvedValueOnce(GUEST_ID).mockResolvedValueOnce({ guestId: 'another-owner' })
    const other = new NextRequest(url, { headers: { Cookie: guestCookie } })
    expect((await GET(other, { params: { id: SESSION_ID } })).status).toBe(404)
    expect((await GET(new NextRequest(url), { params: { id: SESSION_ID } })).status).toBe(401)
    expect(mockCreateChannelSSE).not.toHaveBeenCalled()
  })
})
