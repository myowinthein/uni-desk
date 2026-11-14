import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetGenerativeModel = vi.hoisted(() =>
  vi.fn().mockReturnValue({
    startChat: vi.fn().mockReturnValue({
      sendMessage: vi.fn().mockResolvedValue({ response: { text: () => 'AI response' } }),
    }),
  })
)

vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: vi.fn(function() {
    return { getGenerativeModel: mockGetGenerativeModel }
  }),
}))

const mockQueryRelevantChunks = vi.hoisted(() => vi.fn().mockResolvedValue([]))
vi.mock('@/lib/vector', () => ({ queryRelevantChunks: mockQueryRelevantChunks }))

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
  sessionMessagesKey: (id: string) => `session:${id}:messages`,
  sessionModeKey:    (id: string) => `session:${id}:mode`,
  sessionMetaKey:    (id: string) => `session:${id}:meta`,
  sessionModelKey:   (id: string) => `session:${id}:model`,
  guestSessionsKey:  (id: string) => `guest:${id}:sessions`,
  SESSIONS_ACTIVE_KEY: 'sessions:active',
}))

vi.mock('@/lib/pubsub', () => ({
  publishSession: vi.fn().mockResolvedValue(undefined),
  publishSessions: vi.fn().mockResolvedValue(undefined),
}))

import { POST } from '@/app/api/chat/route'
import { MODELS, DEFAULT_MODEL } from '@/app/chat/constants'
import { publishSession, publishSessions } from '@/lib/pubsub'
import type { SessionMessage, SessionMode } from '@/lib/types'

const VALID_SESSION = '550e8400-e29b-41d4-a716-446655440000'
const VALID_GUEST   = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'

function makeReq(body: unknown) {
  return new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(publishSession).mockReset().mockResolvedValue(undefined)
  vi.mocked(publishSessions).mockReset().mockResolvedValue(undefined)
  redisMocks.get.mockResolvedValue(null)
  redisMocks.set.mockResolvedValue('OK')
  redisMocks.zadd.mockResolvedValue(0)
  mockQueryRelevantChunks.mockResolvedValue([])
  mockGetGenerativeModel.mockReturnValue({
    startChat: vi.fn().mockReturnValue({
      sendMessage: vi.fn().mockResolvedValue({ response: { text: () => 'AI response' } }),
    }),
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('POST /api/chat — input validation', () => {
  it('returns 400 when message is missing', async () => {
    const res = await POST(makeReq({ sessionId: VALID_SESSION }))
    expect(res.status).toBe(400)
  })

  it('returns 400 when message exceeds 4000 characters', async () => {
    const res = await POST(makeReq({ message: 'a'.repeat(4001), sessionId: VALID_SESSION }))
    expect(res.status).toBe(400)
  })

  it('accepts a message exactly 4000 characters long', async () => {
    const res = await POST(makeReq({ message: 'a'.repeat(4000), sessionId: VALID_SESSION }))
    expect(res.status).not.toBe(400)
  })

  it('returns 400 for invalid sessionId format', async () => {
    const res = await POST(makeReq({ message: 'hello', sessionId: 'not-a-uuid' }))
    expect(res.status).toBe(400)
  })

  it('returns 400 for invalid guestId format', async () => {
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, guestId: 'bad' }))
    expect(res.status).toBe(400)
  })

  it('accepts valid UUID guestId', async () => {
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, guestId: VALID_GUEST }))
    expect(res.status).not.toBe(400)
  })
})

async function expectWaitingTurn(mode: SessionMode, handler = POST, previous: SessionMessage[] = []) {
  redisMocks.get.mockImplementation((key: string) => Promise.resolve(
    key.endsWith(':messages') ? structuredClone(previous) : key.endsWith(':mode') ? mode : null
  ))
  const res = await handler(makeReq({
    message: 'Another question', sessionId: VALID_SESSION,
  }))
  const expectedMessages = [...previous, {
    role: 'guest', text: 'Another question', timestamp: expect.any(String),
  }]
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ waiting: true })
  expect(redisMocks.set).toHaveBeenCalledWith('session:' + VALID_SESSION + ':messages', expectedMessages)
  expect(publishSession).toHaveBeenCalledExactlyOnceWith(VALID_SESSION, { messages: expectedMessages, mode })
  expect(publishSessions).toHaveBeenCalledOnce()
  expect(mockQueryRelevantChunks).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()
  expect(redisMocks.set.mock.calls.map(([key]) => key)).not.toContain('session:' + VALID_SESSION + ':model')
  expect(redisMocks.set.mock.calls.map(([key]) => key)).not.toContain('session:' + VALID_SESSION + ':mode')
}

describe('POST /api/chat — session mode', () => {
  it('returns { waiting: true } when mode is "human"', async () => {
    await expectWaitingTurn('human')
  })

  it('returns { waiting: true } when mode is "requested"', async () => {
    await expectWaitingTurn('requested')
  })

  it('stores the guest turn without AI work when mode is ended', async () => {
    await expectWaitingTurn('ended', POST, [{
      role: 'admin', text: 'Support is here', timestamp: '2026-01-01T00:00:00.000Z',
    }])
  })

  it('still records a human-mode turn when Gemini is not configured', async () => {
    const originalKey = process.env.GEMINI_API_KEY
    delete process.env.GEMINI_API_KEY
    vi.resetModules()
    try {
      const { POST: freshPOST } = await import('@/app/api/chat/route')
      await expectWaitingTurn('human', freshPOST)
    } finally {
      if (originalKey === undefined) delete process.env.GEMINI_API_KEY
      else process.env.GEMINI_API_KEY = originalKey
      vi.resetModules()
    }
  })
})

describe('POST /api/chat — session title truncation', () => {
  it('truncates the title to 40 chars + ellipsis when first message is long', async () => {
    const longMessage = 'This is a very long first message that goes beyond forty characters for sure'
    await POST(makeReq({ message: longMessage, sessionId: VALID_SESSION, guestId: VALID_GUEST }))

    const metaSetCall = redisMocks.set.mock.calls.find(
      (args) => (args[0] as string).includes(':meta')
    )
    expect(metaSetCall).toBeDefined()
    const meta = metaSetCall![1] as { title: string }
    expect(meta.title).toBe(longMessage.slice(0, 40) + '…')
  })

  it('uses the full message as title when it is 40 chars or fewer', async () => {
    const shortMessage = 'Short message'
    await POST(makeReq({ message: shortMessage, sessionId: VALID_SESSION, guestId: VALID_GUEST }))

    const metaSetCall = redisMocks.set.mock.calls.find(
      (args) => (args[0] as string).includes(':meta')
    )
    expect(metaSetCall).toBeDefined()
    const meta = metaSetCall![1] as { title: string }
    expect(meta.title).toBe(shortMessage)
  })
})

describe('POST /api/chat — happy path response shape', () => {
  it('returns 200 with a text field on success', async () => {
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, guestId: VALID_GUEST }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveProperty('text')
    expect(typeof body.text).toBe('string')
  })
})

describe('POST /api/chat — stored conversation contract', () => {
  const now = '2026-01-02T03:04:05.000Z'

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now))
  })

  it('stores and publishes the guest turn before generation, then the complete answer', async () => {
    const stored: SessionMessage[][] = []
    const events: Array<{ messages: SessionMessage[]; mode: SessionMode }> = []
    const phases: string[] = []
    redisMocks.set.mockImplementation(async (key: string, value: unknown) => {
      if (key.endsWith(':messages')) {
        const snapshot = structuredClone(value) as SessionMessage[]
        stored.push(snapshot)
        phases.push(snapshot.length === 1 ? 'guest stored' : 'answer stored')
      }
      return 'OK'
    })
    vi.mocked(publishSession).mockImplementation(async (_id, payload) => {
      events.push(structuredClone(payload))
      phases.push(payload.messages.length === 1 ? 'guest event' : 'answer event')
    })
    const sendMessage = vi.fn().mockImplementation(async () => {
      phases.push('generation')
      return { response: { text: () => 'Course answer' } }
    })
    mockGetGenerativeModel.mockReturnValue({ startChat: vi.fn().mockReturnValue({ sendMessage }) })

    const res = await POST(makeReq({
      message: 'Course question', sessionId: VALID_SESSION, guestId: VALID_GUEST,
      deviceInfo: { os: 'Synthetic OS' },
    }))
    const guest: SessionMessage = { role: 'guest', text: 'Course question', timestamp: now }
    const answer: SessionMessage = { role: 'ai', text: 'Course answer', timestamp: now }
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Course answer' })
    expect(stored).toEqual([[guest], [guest, answer]])
    expect(events).toEqual([
      { messages: [guest], mode: 'ai' },
      { messages: [guest, answer], mode: 'ai' },
    ])
    expect(phases).toEqual(['guest stored', 'guest event', 'generation', 'answer stored', 'answer event'])
    expect(publishSessions).toHaveBeenCalledTimes(2)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith('Course question')
    expect(redisMocks.zadd.mock.calls).toEqual([
      ['guest:' + VALID_GUEST + ':sessions', { score: Date.now(), member: VALID_SESSION }],
      ['sessions:active', { score: Date.now(), member: VALID_SESSION }],
    ])
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + VALID_SESSION + ':meta', {
      title: 'Course question', createdAt: now, guestId: VALID_GUEST, os: 'Synthetic OS',
    })
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + VALID_SESSION + ':mode', 'ai')
  })

  it('keeps existing turns and does not recreate first-message metadata on a follow-up', async () => {
    const previous: SessionMessage[] = [
      { role: 'guest', text: 'First question', timestamp: '2026-01-01T00:00:00.000Z' },
      { role: 'ai', text: 'First answer', timestamp: '2026-01-01T00:00:01.000Z' },
    ]
    redisMocks.get.mockImplementation((key: string) => Promise.resolve(
      key.endsWith(':messages') ? structuredClone(previous) : key.endsWith(':mode') ? 'ai' : null
    ))
    const res = await POST(makeReq({ message: 'Follow-up', sessionId: VALID_SESSION, guestId: VALID_GUEST }))
    expect(res.status).toBe(200)
    expect(redisMocks.set).toHaveBeenLastCalledWith('session:' + VALID_SESSION + ':messages', [
      ...previous,
      { role: 'guest', text: 'Follow-up', timestamp: now },
      { role: 'ai', text: 'AI response', timestamp: now },
    ])
    expect(redisMocks.set.mock.calls.map(([key]) => key)).not.toContain('session:' + VALID_SESSION + ':meta')
    expect(redisMocks.set.mock.calls.map(([key]) => key)).not.toContain('session:' + VALID_SESSION + ':mode')
    expect(redisMocks.zadd).toHaveBeenCalledWith('guest:' + VALID_GUEST + ':sessions', {
      score: Date.now(), member: VALID_SESSION,
    })
    expect(redisMocks.zadd).toHaveBeenCalledWith('sessions:active', {
      score: Date.now(), member: VALID_SESSION,
    })
  })

  it('sends only the latest twenty guest/AI turns as history, with the new turn separate', async () => {
    const transcript: SessionMessage[] = [
      { role: 'guest', text: 'Old question', timestamp: now },
      { role: 'ai', text: 'Old answer', timestamp: now },
    ]
    const expectedHistory: Array<{ role: string; parts: Array<{ text: string }> }> = []
    for (let i = 0; i < 10; i++) {
      transcript.push(
        { role: 'guest', text: 'Question ' + i, timestamp: now },
        { role: 'ai', text: 'Answer ' + i, timestamp: now },
        { role: 'admin', text: 'Support-only note ' + i, timestamp: now },
      )
      expectedHistory.push(
        { role: 'user', parts: [{ text: 'Question ' + i }] },
        { role: 'model', parts: [{ text: 'Answer ' + i }] },
      )
    }
    redisMocks.get.mockImplementation((key: string) => Promise.resolve(
      key.endsWith(':messages') ? transcript : key.endsWith(':mode') ? 'ai' : null
    ))
    const sendMessage = vi.fn().mockResolvedValue({ response: { text: () => 'New answer' } })
    const startChat = vi.fn().mockReturnValue({ sendMessage })
    mockGetGenerativeModel.mockReturnValue({ startChat })
    await POST(makeReq({ message: 'New question', sessionId: VALID_SESSION }))
    expect(startChat).toHaveBeenCalledExactlyOnceWith({ history: expectedHistory })
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith('New question')
  })

  it('keeps the preferred model after a nondefault-first fallback succeeds', async () => {
    const selected = MODELS.find((model) => model !== DEFAULT_MODEL)!
    const order = [selected, ...MODELS.filter((model) => model !== selected)]
    const attempts = new Map(order.map((model) => [
      model, vi.fn().mockImplementation(async () => {
        if (model !== order[order.length - 1]) throw new Error('Synthetic model unavailable')
        return { response: { text: () => 'Fallback answer' } }
      }),
    ]))
    mockGetGenerativeModel.mockImplementation((opts: { model: (typeof MODELS)[number] }) => ({
      startChat: vi.fn().mockReturnValue({ sendMessage: attempts.get(opts.model) }),
    }))
    const res = await POST(makeReq({ message: 'Question', sessionId: VALID_SESSION, model: selected }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Fallback answer' })
    expect(mockGetGenerativeModel.mock.calls.map(([opts]) => opts.model)).toEqual(order)
    for (const attempt of attempts.values()) expect(attempt).toHaveBeenCalledExactlyOnceWith('Question')
    expect(redisMocks.set.mock.calls.filter(([key]) => key === 'session:' + VALID_SESSION + ':model'))
      .toEqual([['session:' + VALID_SESSION + ':model', selected]])
  })
})

describe('POST /api/chat — Google Search grounding', () => {
  it('uses googleSearchRetrieval tool for education-related queries with no local chunks', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What universities offer MBA programs?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeDefined()
    expect(JSON.stringify(callArgs.tools)).toContain('googleSearchRetrieval')
  })

  it('does NOT use grounding for non-education queries even with no local chunks', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What is the weather like today?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('does NOT use grounding when local chunks are available', async () => {
    mockQueryRelevantChunks.mockResolvedValue(['Some university data chunk'])
    await POST(makeReq({ message: 'Tell me about MBA programs', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('uses grounding WITH local context for a contact query even when chunks exist', async () => {
    mockQueryRelevantChunks.mockResolvedValue(['Some university data chunk'])
    await POST(makeReq({ message: 'What is the email address for the MBA program?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearchRetrieval')
    expect(callArgs?.systemInstruction).toContain('Some university data chunk')
  })
})

describe('POST /api/chat — grounding: uni shorthand and recentContext', () => {
  it('triggers grounding when message contains "uni" as a standalone word', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What uni should I apply to?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearchRetrieval')
  })

  it('does NOT trigger grounding for "unique" (not a word-boundary match)', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What is unique about this place?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('triggers grounding on a follow-up with no edu keywords when prior session messages contain edu context', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    redisMocks.get.mockImplementation((key: string) => {
      if (key.includes(':messages'))
        return Promise.resolve([{ role: 'guest', text: 'Tell me about MBA programs', timestamp: '2024-01-01' }])
      return Promise.resolve(null)
    })
    await POST(makeReq({ message: 'can you search online?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearchRetrieval')
  })
})

describe('POST /api/chat — Gemini error handling', () => {
  it('returns 503 only after every model in MODELS has failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetGenerativeModel.mockReturnValue({
      startChat: vi.fn().mockReturnValue({
        sendMessage: vi.fn().mockRejectedValue(new Error('Gemini overloaded')),
      }),
    })
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION }))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error).toMatch(/temporarily unavailable/i)
    expect(mockGetGenerativeModel).toHaveBeenCalledTimes(MODELS.length)
    const guestOnly = [{ role: 'guest', text: 'hello', timestamp: expect.any(String) }]
    expect(redisMocks.set.mock.calls.filter(([key]) => key === 'session:' + VALID_SESSION + ':messages'))
      .toEqual([['session:' + VALID_SESSION + ':messages', guestOnly]])
    expect(publishSession).toHaveBeenCalledExactlyOnceWith(VALID_SESSION, { messages: guestOnly, mode: 'ai' })
    expect(publishSessions).toHaveBeenCalledOnce()
  })

  it('returns a quota-specific message when the error mentions 429', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetGenerativeModel.mockReturnValue({
      startChat: vi.fn().mockReturnValue({
        sendMessage: vi.fn().mockRejectedValue(new Error('[429 Too Many Requests] quota exceeded')),
      }),
    })
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION }))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error).toMatch(/request limit reached/i)
  })

  it('returns a quota-specific message when the error mentions quota without a 429 code', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetGenerativeModel.mockReturnValue({
      startChat: vi.fn().mockReturnValue({
        sendMessage: vi.fn().mockRejectedValue(new Error('quota exceeded for this project')),
      }),
    })
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION }))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error).toMatch(/request limit reached/i)
  })

  it('falls through to the next model in MODELS when the first attempt fails', async () => {
    mockGetGenerativeModel.mockImplementation((opts: { model: string }) => ({
      startChat: vi.fn().mockReturnValue({
        sendMessage: opts.model === DEFAULT_MODEL
          ? vi.fn().mockRejectedValue(new Error('Gemini overloaded'))
          : vi.fn().mockResolvedValue({ response: { text: () => 'fallback response' } }),
      }),
    }))
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.text).toBe('fallback response')
    expect(mockGetGenerativeModel).toHaveBeenCalledTimes(2)
  })
})

describe('POST /api/chat — model validation', () => {
  it('falls back to DEFAULT_MODEL when an unknown model name is provided', async () => {
    await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, model: 'gpt-4-turbo' }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.model).toBe(DEFAULT_MODEL)
  })

  it('uses the provided model when it is a valid known model', async () => {
    await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, model: 'gemini-3.8-flash' }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.model).toBe('gemini-3.8-flash')
  })

  it('writes the resolved model to Redis under sessionModelKey', async () => {
    await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, model: 'gemini-3.8-flash' }))
    const modelSetCall = redisMocks.set.mock.calls.find(
      (args) => (args[0] as string) === `session:${VALID_SESSION}:model`
    )
    expect(modelSetCall).toBeDefined()
    expect(modelSetCall![1]).toBe('gemini-3.8-flash')
  })
})

describe('POST /api/chat — missing GEMINI_API_KEY', () => {
  it('returns 500 when GEMINI_API_KEY is not configured', async () => {
    const origKey = process.env.GEMINI_API_KEY
    delete process.env.GEMINI_API_KEY
    vi.resetModules()
    try {
      const { POST: freshPOST } = await import('@/app/api/chat/route')
      const req = makeReq({ message: 'hello', sessionId: VALID_SESSION })
      const res = await freshPOST(req)
      expect(res.status).toBe(500)
      const body = await res.json()
      expect(body.error).toMatch(/GEMINI_API_KEY/i)
    } finally {
      process.env.GEMINI_API_KEY = origKey
      vi.resetModules()
    }
  })
})
