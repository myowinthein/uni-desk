import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth'

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule())

import { verifyAdminToken } from '@/lib/admin-auth'
const mockVerify = vi.mocked(verifyAdminToken)

const mockSetSessionMode = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('@/lib/session-actions', () => ({ setSessionMode: mockSetSessionMode }))

const mockPublish = vi.hoisted(() => ({
  publishSession: vi.fn().mockResolvedValue(undefined),
  publishTyping:  vi.fn().mockResolvedValue(undefined),
  publishSessions: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/pubsub', () => mockPublish)

const redisMocks = vi.hoisted(() => ({
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue('OK'),
  zadd: vi.fn().mockResolvedValue(0),
}))
vi.mock('@/lib/redis', () => ({
  redis: {
    get: redisMocks.get,
    set: redisMocks.set,
    zadd: redisMocks.zadd,
  },
  sessionMetaKey: (id: string) => `session:${id}:meta`,
  sessionMessagesKey: (id: string) => `session:${id}:messages`,
  sessionModeKey:     (id: string) => `session:${id}:mode`,
  SESSIONS_ACTIVE_KEY: 'sessions:active',
}))

import { POST as joinPOST }    from '@/app/api/admin/sessions/[id]/join/route'
import { POST as leavePOST }   from '@/app/api/admin/sessions/[id]/leave/route'
import { POST as messagePOST } from '@/app/api/admin/sessions/[id]/message/route'
import { POST as typingPOST }  from '@/app/api/admin/sessions/[id]/typing/route'
import { GET  as sessionGET }  from '@/app/api/admin/sessions/[id]/route'

const SESSION = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const makeParams = (id = SESSION) => ({ params: { id } })
const makeReq = (path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/sessions/${SESSION}/${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Cookie: 'admin_token=tok' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

beforeEach(() => {
  vi.clearAllMocks()
  mockVerify.mockResolvedValue(true)
  redisMocks.get.mockResolvedValue(null)
  redisMocks.set.mockResolvedValue('OK')
  redisMocks.zadd.mockResolvedValue(0)
})

afterEach(() => {
  vi.useRealTimers()
})

// ── JOIN ─────────────────────────────────────────────────────────────────────
describe('POST /api/admin/sessions/[id]/join', () => {
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await joinPOST(makeReq('join'), makeParams())
    expect(res.status).toBe(401)
  })

  it('calls setSessionMode with "human" and returns ok', async () => {
    const res = await joinPOST(makeReq('join'), makeParams())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mockSetSessionMode).toHaveBeenCalledWith(SESSION, 'human')
  })
})

// ── LEAVE ────────────────────────────────────────────────────────────────────
describe('POST /api/admin/sessions/[id]/leave', () => {
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await leavePOST(makeReq('leave'), makeParams())
    expect(res.status).toBe(401)
  })

  it('calls setSessionMode with "ai" and returns ok', async () => {
    const res = await leavePOST(makeReq('leave'), makeParams())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mockSetSessionMode).toHaveBeenCalledWith(SESSION, 'ai')
  })
})

// ── MESSAGE ──────────────────────────────────────────────────────────────────
describe('POST /api/admin/sessions/[id]/message', () => {
  const now = '2026-01-02T03:04:05.000Z'
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now))
  })

  function expectNoMessageEffects() {
    expect(redisMocks.get).not.toHaveBeenCalled()
    expect(redisMocks.set).not.toHaveBeenCalled()
    expect(redisMocks.zadd).not.toHaveBeenCalled()
    expect(mockPublish.publishSession).not.toHaveBeenCalled()
    expect(mockPublish.publishSessions).not.toHaveBeenCalled()
  }
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await messagePOST(makeReq('message', { text: 'hi' }), makeParams())
    expect(res.status).toBe(401)
    expectNoMessageEffects()
  })

  it('returns 400 for missing text', async () => {
    const res = await messagePOST(makeReq('message', {}), makeParams())
    expect(res.status).toBe(400)
    expectNoMessageEffects()
  })

  it('returns 400 for a non-string text value', async () => {
    const res = await messagePOST(makeReq('message', { text: 123 }), makeParams())
    expect(res.status).toBe(400)
    expectNoMessageEffects()
  })

  it('returns 400 for a malformed JSON body', async () => {
    const req = new NextRequest(`http://localhost/api/admin/sessions/${SESSION}/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: 'admin_token=tok' },
      body: '{not valid json',
    })
    const res = await messagePOST(req, makeParams())
    expect(res.status).toBe(400)
    expectNoMessageEffects()
  })

  it('appends message, publishes, and returns ok', async () => {
    const existing = [{ role: 'guest', text: 'Hello', timestamp: '2024-01-01T00:00:00Z' }]
    redisMocks.get
      .mockResolvedValueOnce(null)     // sessionMeta
      .mockResolvedValueOnce(existing) // sessionMessages
      .mockResolvedValueOnce('human')  // sessionMode
    const res = await messagePOST(makeReq('message', { text: 'Reply here' }), makeParams())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const updated = [
      ...existing,
      { role: 'admin', text: 'Reply here', timestamp: now },
    ]
    expect(redisMocks.set).toHaveBeenCalledTimes(2)
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + SESSION + ':messages', updated)
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + SESSION + ':mode', 'human')
    expect(redisMocks.zadd).toHaveBeenCalledExactlyOnceWith('sessions:active', {
      score: Date.now(), member: SESSION,
    })
    expect(mockPublish.publishSession).toHaveBeenCalledExactlyOnceWith(SESSION, { messages: updated, mode: 'human' })
    expect(mockPublish.publishSessions).toHaveBeenCalledOnce()
  })

  it('returns only the confirmed reply for a retried Staff send', async () => {
    const clientMessageId = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';
    const reply = { role: 'admin', text: 'Reply here', timestamp: now, clientMessageId };
    redisMocks.get.mockResolvedValueOnce(null).mockResolvedValueOnce([reply]).mockResolvedValueOnce('human');

    const response = await messagePOST(makeReq('message', { text: reply.text, clientMessageId, response: 'message' }), makeParams());
    expect(await response.json()).toEqual({ message: reply, mode: 'human' });
    expect(redisMocks.set).not.toHaveBeenCalled();
    expect(mockPublish.publishSession).not.toHaveBeenCalled();
  });

  it.each(['ai', 'requested', 'ended'] as const)(
    'preserves an existing %s mode when sending an admin reply',
    async (mode) => {
      redisMocks.get.mockImplementation((key: string) => Promise.resolve(
        key.endsWith(':messages') ? [] : mode
      ))
      const res = await messagePOST(makeReq('message', { text: 'Reply' }), makeParams())
      const messages = [{ role: 'admin', text: 'Reply', timestamp: now }]
      expect(res.status).toBe(200)
      expect(redisMocks.set).toHaveBeenCalledWith('session:' + SESSION + ':messages', messages)
      expect(redisMocks.set).toHaveBeenCalledWith('session:' + SESSION + ':mode', mode)
      expect(mockPublish.publishSession).toHaveBeenCalledExactlyOnceWith(SESSION, { messages, mode })
    },
  )

  it.each([
    { label: '4000 UTF-16 units of emoji', text: '😀'.repeat(2000), status: 200 },
    { label: '4001 UTF-16 units including emoji', text: '😀'.repeat(2000) + 'a', status: 400 },
    { label: '4001 submitted units despite a shorter trimmed value', text: ' ' + 'a'.repeat(3999) + ' ', status: 400 },
  ])('enforces the submitted length for $label', async ({ text, status }) => {
    const res = await messagePOST(makeReq('message', { text }), makeParams())
    expect(res.status).toBe(status)
    if (status === 400) {
      expectNoMessageEffects()
    } else {
      const messages = [{ role: 'admin', text, timestamp: now }]
      expect(redisMocks.set).toHaveBeenCalledWith('session:' + SESSION + ':messages', messages)
      expect(mockPublish.publishSession).toHaveBeenCalledExactlyOnceWith(SESSION, {
        messages, mode: 'human',
      })
    }
  })

  it('returns success without duplicating a saved reply when the first response fails', async () => {
    const store = new Map<string, unknown>([[`session:${SESSION}:mode`, 'human']])
    redisMocks.get.mockImplementation(async (key: string) => store.get(key) ?? null)
    redisMocks.set.mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value)
      return 'OK'
    })
    mockPublish.publishSession.mockRejectedValueOnce(new Error('Connection lost after saving'))
    const reply = { text: 'The transcript is required.', clientMessageId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }

    await expect(messagePOST(makeReq('message', reply), makeParams())).rejects.toThrow('Connection lost')
    const retry = await messagePOST(makeReq('message', reply), makeParams())
    const detail = await sessionGET(makeReq(''), makeParams())
    const { messages } = await detail.json()

    expect(retry.status).toBe(200)
    expect(messages).toEqual([{ role: 'admin', ...reply, timestamp: now }])
  })

  it('persists mode when a session had none, and a re-fetch reflects it', async () => {
    const store = new Map<string, unknown>()
    redisMocks.get.mockImplementation((key: string) => Promise.resolve(store.get(key) ?? null))
    redisMocks.set.mockImplementation((key: string, value: unknown) => {
      store.set(key, value)
      return Promise.resolve('OK')
    })

    await messagePOST(makeReq('message', { text: 'First reply' }), makeParams())

    const res = await sessionGET(makeReq(''), makeParams())
    const body = await res.json()
    expect(body.mode).toBe('human')
  })
})

// ── TYPING ───────────────────────────────────────────────────────────────────
describe('POST /api/admin/sessions/[id]/typing', () => {
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await typingPOST(makeReq('typing'), makeParams())
    expect(res.status).toBe(401)
  })

  it('publishes typing event and returns ok', async () => {
    const res = await typingPOST(makeReq('typing'), makeParams())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(mockPublish.publishTyping).toHaveBeenCalledWith(SESSION)
  })
})

// ── GET /api/admin/sessions/[id] ─────────────────────────────────────────────
describe('GET /api/admin/sessions/[id]', () => {
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await sessionGET(makeReq(''), makeParams())
    expect(res.status).toBe(401)
  })

  it('returns messages and mode from Redis', async () => {
    const msgs = [{ role: 'guest', text: 'hi', timestamp: '2024-01-01T00:00:00Z' }]
    redisMocks.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(msgs)
      .mockResolvedValueOnce('ai')
    const res = await sessionGET(makeReq(''), makeParams())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.messages).toEqual(msgs)
    expect(body.mode).toBe('ai')
  })

  it('returns empty messages and "ai" mode when nothing is stored', async () => {
    redisMocks.get.mockResolvedValue(null)
    const res = await sessionGET(makeReq(''), makeParams())
    const body = await res.json()
    expect(body.messages).toEqual([])
    expect(body.mode).toBe('ai')
  })
})
