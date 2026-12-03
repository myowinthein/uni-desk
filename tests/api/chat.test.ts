import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { guestCookie } from '@/tests/helpers/guest-cookie'

const mockGetGenerativeModel = vi.hoisted(() =>
  vi.fn().mockReturnValue({
    startChat: vi.fn().mockReturnValue({
      sendMessage: vi.fn().mockResolvedValue({ response: { text: () => 'AI response' } }),
    }),
  })
)

vi.mock('@google/generative-ai', async (importOriginal) => ({
  ...await importOriginal<typeof import('@google/generative-ai')>(),
  GoogleGenerativeAI: vi.fn(function() {
    return { getGenerativeModel: mockGetGenerativeModel }
  }),
}))

const mockQueryRelevantChunks = vi.hoisted(() => vi.fn().mockResolvedValue([]))
const waitUntil = vi.hoisted(() => vi.fn<(task: Promise<void>) => void>())
vi.mock('@vercel/functions', () => ({ waitUntil }))
vi.mock('@/lib/vector', () => ({ queryRelevantChunks: mockQueryRelevantChunks }))

const redisMocks = vi.hoisted(() => ({
  get: vi.fn().mockResolvedValue(null),
  eval: vi.fn().mockResolvedValue(0),
  set: vi.fn().mockResolvedValue('OK'),
  zadd: vi.fn().mockResolvedValue(0),
}))

vi.mock('@/lib/redis', () => ({
  redis: {
    get: redisMocks.get,
    eval: redisMocks.eval,
    set: redisMocks.set,
    zadd: redisMocks.zadd,
  },
  sessionMessagesKey: (id: string) => `session:${id}:messages`,
  sessionModeKey:    (id: string) => `session:${id}:mode`,
  sessionMetaKey:    (id: string) => `session:${id}:meta`,
  sessionModelKey:   (id: string) => `session:${id}:model`,
  guestSessionsKey:  (id: string) => `guest:${id}:sessions`,
  SESSIONS_ACTIVE_KEY: 'sessions:active',
  SOURCES_KEY: 'sources:list',
}))

vi.mock('@/lib/pubsub', () => ({
  publishGuestTitleChange: vi.fn().mockResolvedValue(undefined),
  publishSession: vi.fn().mockResolvedValue(undefined),
  publishSessions: vi.fn().mockResolvedValue(undefined),
}))

import { POST } from '@/app/api/chat/route'
import { MODELS, DEFAULT_MODEL } from '@/app/chat/constants'
import { publishGuestTitleChange, publishSession, publishSessions } from '@/lib/pubsub'
import type { SessionMessage, SessionMode } from '@/lib/types'

const VALID_SESSION = '550e8400-e29b-41d4-a716-446655440000'
const VALID_GUEST   = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'
const CLIENT_MESSAGE = 'ea66f45d-eefa-4fa6-bf9c-da8d1aadc129'
const sourceId = 'programs-source'
const workbookName = 'admissions.xlsx'
const workbookChunk = { sourceId, chunkIndex: 2, text: 'Sheet: Courses\nProgram,Fee\nComputer Science,£9000' }
const webSource = { kind: 'web', title: 'University fees', url: 'https://university.example/fees' }

function groundedReply(text: string) {
  return { response: { text: () => text, candidates: [{ groundingMetadata: {
    groundingChunks: [{ web: { title: webSource.title, uri: webSource.url } }],
    groundingSupports: [{ groundingChunkIndices: [0] }],
  } }] } }
}

function makeReq(body: unknown, cookie = guestCookie) {
  return new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(publishSession).mockReset().mockResolvedValue(undefined)
  vi.mocked(publishSessions).mockReset().mockResolvedValue(undefined)
  redisMocks.get.mockImplementation(async (key: string) => {
    if (key.startsWith('guest:token:')) return VALID_GUEST
    if (key === 'sources:list') return [{ id: sourceId, filename: workbookName }]
    return null
  })
  redisMocks.eval.mockResolvedValue(0)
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
})

function storedChat(messages: SessionMessage[], mode: SessionMode) {
  redisMocks.get.mockImplementation(async (key: string) => {
    if (key.startsWith('guest:token:')) return VALID_GUEST
    if (key.endsWith(':meta')) return { guestId: VALID_GUEST }
    if (key.endsWith(':messages')) return structuredClone(messages)
    if (key.endsWith(':mode')) return mode
    if (key === 'sources:list') return [{ id: sourceId, filename: workbookName }]
    return null
  })
}

async function expectWaitingTurn(mode: SessionMode, handler = POST, previous: SessionMessage[] = []) {
  storedChat(previous, mode)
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
    const longMessage = 'What are the scholarship deadlines for computer science at Bristol?'
    await POST(makeReq({ message: longMessage, sessionId: VALID_SESSION, guestId: VALID_GUEST }))

    const metaSetCall = redisMocks.set.mock.calls.find(
      (args) => (args[0] as string).includes(':meta')
    )
    expect(metaSetCall).toBeDefined()
    const meta = metaSetCall![1] as { title: string }
    expect(meta.title).toBe(longMessage.slice(0, 40) + '…')
  })
})

it('keeps small talk untitled and saves the title from the first university reply without a second Gemini call', async () => {
  const hello = 'Yo! 👋'
  const greeting = await POST(makeReq({ message: hello, sessionId: VALID_SESSION }))
  expect(greeting.status).toBe(200)
  const metaKey = `session:${VALID_SESSION}:meta`
  const metadata = redisMocks.set.mock.calls.find(([key]) => key === metaKey)![1] as {
    title: string; guestId: string; createdAt: string;
  }
  expect(metadata.title).toBe('New conversation')
  expect(waitUntil).not.toHaveBeenCalled()

  const first = [{ role: 'guest', text: hello, timestamp: metadata.createdAt }]
  redisMocks.get.mockImplementation(async (key: string) => {
    if (key.startsWith('guest:token:')) return VALID_GUEST
    if (key === metaKey) return metadata
    if (key.endsWith(':messages')) return structuredClone(first)
    return null
  })
  const question = 'How much is tuition at Bristol?'
  const title = 'Bristol tuition fees'
  const updates: string[] = []
  let saveTitle!: () => void
  const allowTitleSave = new Promise<void>(resolve => { saveTitle = resolve })
  redisMocks.eval.mockImplementation(async (_script, [key], args: string[]) => {
    if (key !== metaKey) return 0
    const [guest, timestamp, expected, next] = args
    if (guest !== metadata.guestId || timestamp !== metadata.createdAt || expected !== metadata.title) return 0
    if (next === title) await allowTitleSave
    metadata.title = next
    updates.push(next)
    return 1
  })
  const generateContent = vi.fn()
  mockGetGenerativeModel.mockReturnValue({
    startChat: () => ({ sendMessage: async (message: string) =>
      groundedReply(message === question ? `Here are the fees.\n<chat-title>${title}</chat-title>` : 'Here are the fees.') }),
    generateContent,
  })

  const unrelated = 'What’s the weather today?'
  expect((await POST(makeReq({ message: unrelated, sessionId: VALID_SESSION }))).status).toBe(200)
  first.push({ role: 'guest', text: unrelated, timestamp: metadata.createdAt })
  expect(updates).toEqual([])
  expect(waitUntil).not.toHaveBeenCalled()

  const response = await POST(makeReq({ message: question, sessionId: VALID_SESSION }))
  expect(await response.json()).toEqual({ text: 'Here are the fees.' })
  expect(updates).toEqual([question])
  expect(waitUntil).toHaveBeenCalledOnce()

  saveTitle()
  await waitUntil.mock.calls[0][0]
  expect(updates).toEqual([question, title])
  expect(publishGuestTitleChange).toHaveBeenCalledTimes(2)
  expect(publishGuestTitleChange).toHaveBeenLastCalledWith(VALID_SESSION)

  await POST(makeReq({ message: 'What about scholarships?', sessionId: VALID_SESSION }))
  expect(waitUntil).toHaveBeenCalledOnce()
  expect(metadata.title).toBe(title)
  expect(generateContent).not.toHaveBeenCalled()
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
      return groundedReply('Course answer')
    })
    mockGetGenerativeModel.mockReturnValue({ startChat: vi.fn().mockReturnValue({ sendMessage }) })

    const res = await POST(makeReq({
      message: 'Question about university courses', sessionId: VALID_SESSION, guestId: VALID_GUEST,
      deviceInfo: { os: 'Synthetic OS' },
    }))
    const guest: SessionMessage = { role: 'guest', text: 'Question about university courses', timestamp: now }
    const answer: SessionMessage = { role: 'ai', text: 'Course answer', timestamp: now, sources: [{ ...webSource, kind: 'web' }] }
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Course answer' })
    expect(stored).toEqual([[guest], [guest, answer]])
    expect(events).toEqual([
      { messages: [guest], mode: 'ai' },
      { messages: [guest, answer], mode: 'ai' },
    ])
    expect(phases).toEqual(['guest stored', 'guest event', 'generation', 'answer stored', 'answer event'])
    expect(publishSessions).toHaveBeenCalledTimes(2)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith('Question about university courses')
    expect(redisMocks.zadd.mock.calls).toEqual([
      ['sessions:active', { score: Date.now(), member: VALID_SESSION }],
      ['guest:' + VALID_GUEST + ':sessions', { score: Date.now(), member: VALID_SESSION }],
    ])
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + VALID_SESSION + ':meta', {
      title: 'Question about university courses', createdAt: now, guestId: VALID_GUEST, os: 'Synthetic OS',
    }, { nx: true })
    expect(redisMocks.set).toHaveBeenCalledWith('session:' + VALID_SESSION + ':mode', 'ai')
  })

  it('keeps existing turns and does not recreate first-message metadata on a follow-up', async () => {
    const previous: SessionMessage[] = [
      { role: 'guest', text: 'First question', timestamp: '2026-01-01T00:00:00.000Z' },
      { role: 'ai', text: 'First answer', timestamp: '2026-01-01T00:00:01.000Z' },
    ]
    storedChat(previous, 'ai')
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
    storedChat(transcript, 'ai')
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
    const answerModels: string[] = []
    mockGetGenerativeModel.mockImplementation((opts: { model: (typeof MODELS)[number] }) => ({
      startChat: () => {
        answerModels.push(opts.model)
        return { sendMessage: attempts.get(opts.model) }
      },
    }))
    const res = await POST(makeReq({ message: 'Question', sessionId: VALID_SESSION, model: selected }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Fallback answer' })
    expect(answerModels).toEqual(order)
    for (const attempt of attempts.values()) expect(attempt).toHaveBeenCalledExactlyOnceWith('Question')
    expect(redisMocks.set.mock.calls.filter(([key]) => key === 'session:' + VALID_SESSION + ':model'))
      .toEqual([['session:' + VALID_SESSION + ':model', selected]])
  })
})

describe('POST /api/chat — Google Search grounding', () => {
  it('uses googleSearch tool for education-related queries with no local chunks', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What universities offer MBA programs?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeDefined()
    expect(JSON.stringify(callArgs.tools)).toContain('googleSearch')
  })

  it('does NOT use grounding for non-education queries even with no local chunks', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    const response = await POST(makeReq({ message: 'What is the weather like today?', sessionId: VALID_SESSION }))
    expect(response.status).toBe(200)
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('does NOT use grounding when local chunks are available', async () => {
    mockQueryRelevantChunks.mockResolvedValue([workbookChunk])
    const response = await POST(makeReq({ message: 'Tell me about MBA programs', sessionId: VALID_SESSION }))
    expect(response.status).toBe(200)
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('uses grounding WITH local context for a contact query even when chunks exist', async () => {
    mockQueryRelevantChunks.mockResolvedValue([workbookChunk])
    await POST(makeReq({ message: 'What is the email address for the MBA program?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearch')
    expect(callArgs?.systemInstruction).not.toContain(workbookChunk.text)
  })
})

describe('POST /api/chat — grounding: uni shorthand and recentContext', () => {
  it('triggers grounding when message contains "uni" as a standalone word', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    await POST(makeReq({ message: 'What uni should I apply to?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearch')
  })

  it('does NOT trigger grounding for "unique" (not a word-boundary match)', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    const response = await POST(makeReq({ message: 'What is unique about this place?', sessionId: VALID_SESSION }))
    expect(response.status).toBe(200)
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.tools).toBeUndefined()
  })

  it('triggers grounding on a follow-up with no edu keywords when prior session messages contain edu context', async () => {
    mockQueryRelevantChunks.mockResolvedValue([])
    storedChat([{ role: 'guest', text: 'Tell me about MBA programs', timestamp: '2024-01-01' }], 'ai')
    await POST(makeReq({ message: 'can you search online?', sessionId: VALID_SESSION }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(JSON.stringify(callArgs?.tools)).toContain('googleSearch')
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
    const res = await POST(makeReq({
      message: 'hello', sessionId: VALID_SESSION, clientMessageId: CLIENT_MESSAGE,
    }))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error).toMatch(/temporarily unavailable/i)
    expect(body).toMatchObject({ code: 'AI_UNAVAILABLE', messageSaved: true })
    expect(mockGetGenerativeModel).toHaveBeenCalledTimes(MODELS.length)
    const guestOnly = [{
      role: 'guest', text: 'hello', timestamp: expect.any(String), clientMessageId: CLIENT_MESSAGE,
    }]
    expect(redisMocks.set.mock.calls.filter(([key]) => key === 'session:' + VALID_SESSION + ':messages'))
      .toEqual([['session:' + VALID_SESSION + ':messages', guestOnly]])
    expect(publishSession).toHaveBeenCalledExactlyOnceWith(VALID_SESSION, { messages: guestOnly, mode: 'ai' })
    expect(publishSessions).toHaveBeenCalledOnce()
  })

  it('retains a quota-specific message when the first model is rate-limited and its fallback is unavailable', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetGenerativeModel.mockImplementation(({ model }: { model: string }) => ({
      startChat: vi.fn().mockReturnValue({
        sendMessage: vi.fn().mockRejectedValue(new Error(model === DEFAULT_MODEL ? 'quota exceeded for this project' : 'Gemini unavailable')),
      }),
    }))
    const res = await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION }))
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.error).toMatch(/request limit reached/i)
    expect(body).toMatchObject({ code: 'AI_RATE_LIMITED', messageSaved: true })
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

it('rejects an already saved send without writing or generating another turn', async () => {
  const messages: SessionMessage[] = [
    { role: 'guest', text: 'hello', timestamp: '2026-01-01T00:00:00.000Z', clientMessageId: CLIENT_MESSAGE },
  ]
  storedChat(messages, 'ai')

  const retry = await POST(makeReq({
    message: 'hello', sessionId: VALID_SESSION, clientMessageId: CLIENT_MESSAGE,
  }))
  expect(retry.status).toBe(409)
  expect(await retry.json()).toMatchObject({ messageSaved: true })
  expect(redisMocks.set).not.toHaveBeenCalled()
  expect(publishSession).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()

  const newMessageId = '10a1eb90-1254-41cc-9006-d966838638f8'
  const next = await POST(makeReq({
    message: 'hello', sessionId: VALID_SESSION, clientMessageId: newMessageId,
  }))
  expect(next.status).toBe(200)
  expect(redisMocks.set).toHaveBeenCalledWith(`session:${VALID_SESSION}:messages`, [
    ...messages,
    { role: 'guest', text: 'hello', timestamp: expect.any(String), clientMessageId: newMessageId },
    { role: 'ai', text: 'AI response', timestamp: expect.any(String) },
  ])
})

describe('POST /api/chat — model validation', () => {
  it('falls back to DEFAULT_MODEL when an unknown model name is provided', async () => {
    await POST(makeReq({ message: 'hello', sessionId: VALID_SESSION, model: 'gpt-4-turbo' }))
    const callArgs = mockGetGenerativeModel.mock.calls[0]?.[0]
    expect(callArgs?.model).toBe(DEFAULT_MODEL)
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

it('requires a guest cookie before creating a conversation', async () => {
  const response = await POST(makeReq({ sessionId: VALID_SESSION, guestId: VALID_GUEST, message: 'Example' }, ''))
  expect(response.status).toBe(401)
  expect(redisMocks.set).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()
})

it('cannot append to another guest’s conversation even with a valid cookie', async () => {
  redisMocks.get.mockImplementation(async (key: string) =>
    key.startsWith('guest:token:') ? VALID_GUEST : key.endsWith(':meta') ? { guestId: 'another-guest' } : null
  )
  const response = await POST(makeReq({ sessionId: VALID_SESSION, message: 'Example' }))
  expect(response.status).toBe(404)
  expect(redisMocks.set).not.toHaveBeenCalled()
  expect(publishSession).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()
})

it('rejects a rate-limited turn before storing, publishing, or calling Gemini', async () => {
  redisMocks.eval.mockResolvedValue(24)
  const response = await POST(makeReq({ message: 'A question', sessionId: VALID_SESSION }))
  expect(response.status).toBe(429)
  expect(response.headers.get('retry-after')).toBe('24')
  expect(await response.json()).toMatchObject({ code: 'GUEST_AI_LIMIT' })
  expect(redisMocks.set).not.toHaveBeenCalled()
  expect(publishSession).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()
})

it('claims a new conversation for the cookie owner and ignores ownership sent as device info', async () => {
  await POST(makeReq({
    message: 'A first question',
    sessionId: VALID_SESSION,
    deviceInfo: { guestId: 'unrelated', title: 'unrelated', browser: 'Browser name' },
  }))
  expect(redisMocks.set).toHaveBeenCalledWith(`session:${VALID_SESSION}:meta`, {
    guestId: VALID_GUEST, title: 'New conversation', createdAt: expect.any(String), browser: 'Browser name',
  }, { nx: true })
})

it('does not save a message after losing a concurrent ownership claim', async () => {
  redisMocks.get.mockResolvedValueOnce(VALID_GUEST)
    .mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ guestId: 'another-guest' })
  redisMocks.set.mockResolvedValueOnce(null)
  const response = await POST(makeReq({ message: 'Concurrent first message', sessionId: VALID_SESSION }))
  expect(response.status).toBe(404)
  expect(redisMocks.set).toHaveBeenCalledTimes(1)
  expect(publishSession).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel).not.toHaveBeenCalled()
})

it('keeps a Cedarbridge follow-up on sample data and stores only cited sample records', async () => {
  storedChat([{
    role: 'guest', text: 'Compare programs at Cedarbridge University', timestamp: '2026-11-30T12:00:00Z',
  }], 'ai')
  const sendMessage = vi.fn().mockResolvedValue({
    response: { text: () => JSON.stringify({ status: 'answered', claims: [
      { text: 'Computer Science takes three years in the sample.', sourceIds: ['S1'] },
    ] }) },
  })
  mockGetGenerativeModel.mockReturnValue({ startChat: vi.fn().mockReturnValue({ sendMessage }) })

  const response = await POST(makeReq({ message: 'What about that course?', sessionId: VALID_SESSION }))
  expect(response.status).toBe(200)
  expect(mockQueryRelevantChunks).not.toHaveBeenCalled()
  expect(mockGetGenerativeModel.mock.calls[0][0].tools).toBeUndefined()
  expect(mockGetGenerativeModel.mock.calls[0][0].systemInstruction).toContain('fictional university')
  const ai = vi.mocked(publishSession).mock.lastCall?.[1].messages.at(-1)
  expect(ai?.text).toContain('These details come from the fictional Cedarbridge University sample.')
  expect(ai?.sources).toEqual([{
    kind: 'sample', id: 'S1', title: expect.stringContaining('Computer Science'),
    excerpt: expect.stringContaining('three years'),
  }])
  expect(redisMocks.set).toHaveBeenLastCalledWith(`session:${VALID_SESSION}:messages`, expect.arrayContaining([ai]))
})

it('stores only HTTPS web references attributed to a grounded reply', async () => {
  mockGetGenerativeModel.mockReturnValue({
    startChat: vi.fn().mockReturnValue({
      sendMessage: vi.fn().mockResolvedValue({
        response: {
          text: () => 'Consult the admissions office.',
          candidates: [{ groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://university.example/admissions', title: 'Admissions office' } },
              { web: { uri: 'https://university.example/irrelevant', title: 'Uncited result' } },
              { web: { uri: 'http://university.example/insecure' } },
            ],
            groundingSupports: [{ groundingChunkIndices: [0, 2] }],
          } }],
        },
      }),
    }),
  })

  const response = await POST(makeReq({ message: 'Where is the university admissions office?', sessionId: VALID_SESSION }))
  expect(response.status).toBe(200)
  expect(vi.mocked(publishSession).mock.lastCall?.[1].messages.at(-1)?.sources).toEqual([
    { kind: 'web', title: 'Admissions office', url: 'https://university.example/admissions' },
  ])
})

it('uses the saved official URL for a guest website citation and excludes a paused page', async () => {
  const official = 'https://www.ox.ac.uk/admissions/undergraduate/fees-and-funding'
  const get = redisMocks.get.getMockImplementation()!
  redisMocks.get.mockImplementation(key => key === 'sources:list' ? Promise.resolve([
    { id: 'funding', filename: 'Oxford funding', website: { url: official } },
    { id: 'paused', filename: 'Old funding', website: { url: 'https://www.ox.ac.uk/old' }, enabled: false },
  ]) : get(key))
  mockQueryRelevantChunks.mockResolvedValue([
    { sourceId: 'funding', chunkIndex: 0, text: 'Bursary applications close on 30 April.' },
    { sourceId: 'paused', chunkIndex: 0, text: 'Bursary applications close on 1 April.' },
  ])
  const sendMessage = vi.fn().mockResolvedValue({ response: { text: () => JSON.stringify({
    status: 'answered', claims: [{ text: 'The bursary deadline is 30 April.', sourceIds: ['S1'] }],
  }) } })
  mockGetGenerativeModel.mockReturnValue({ startChat: vi.fn().mockReturnValue({ sendMessage }) })
  const response = await POST(makeReq({ message: 'When is the Oxford university bursary deadline?', sessionId: VALID_SESSION }))
  expect(response.status).toBe(200)
  expect(mockQueryRelevantChunks.mock.lastCall?.[2]).toEqual(['funding'])
  expect(vi.mocked(publishSession).mock.lastCall?.[1].messages.at(-1)?.sources).toMatchObject([
    { id: 'S1', kind: 'website', title: 'Oxford funding', sourceUrl: official },
  ])
})

it('retrieves a follow-up using its university context and publishes only claims with valid spreadsheet references', async () => {
  const topic = 'Tell me about the Computer Science program at Bristol'
  const question = 'How much is it?'
  storedChat([{ role: 'guest', text: topic, timestamp: '2026-11-30T12:00:00Z' }], 'ai')
  const getStoredChat = redisMocks.get.getMockImplementation()!
  redisMocks.get.mockImplementation(key => key === 'sources:list'
    ? Promise.resolve([{ id: sourceId, filename: workbookName }, { id: 'paused-upload', filename: 'paused.csv', enabled: false }])
    : getStoredChat(key))
  mockQueryRelevantChunks.mockResolvedValue([
    workbookChunk,
    { sourceId: 'paused-upload', chunkIndex: 0, text: 'Fees were £1' },
  ])
  const sendMessage = vi.fn().mockResolvedValue({
    response: { text: () => JSON.stringify({
      status: 'partial',
      claims: [
        { text: 'The listed fee is £9,000.', sourceIds: ['S1'] },
        { text: 'Fees were £1.', sourceIds: ['S1', 'S2'] },
        { text: 'The deadline is tomorrow.', sourceIds: [] },
      ],
      missing: ['the application deadline'],
    }) },
  })
  mockGetGenerativeModel.mockReturnValue({ startChat: () => ({ sendMessage }) })
  const response = await POST(makeReq({ message: question, sessionId: VALID_SESSION }))

  expect(response.status).toBe(200)
  expect(mockQueryRelevantChunks).toHaveBeenCalledExactlyOnceWith(`${question}\n${topic}`, undefined, ['programs-source'])
  const evidence = [{ kind: 'excerpt', id: 'S1', title: 'admissions.xlsx · Courses · Excerpt 3', excerpt: workbookChunk.text }]
  expect(JSON.parse(sendMessage.mock.calls[0][0])).toEqual({ question, earlierQuestion: topic, evidence })
  expect(mockGetGenerativeModel.mock.calls[0][0].systemInstruction).not.toContain(workbookChunk.text)
  const answer = 'The listed fee is £9,000. [S1]\n\nI couldn’t verify the application deadline from these sources.'
  expect(await response.json()).toEqual({ text: answer })
  expect(vi.mocked(publishSession).mock.lastCall?.[1].messages.at(-1)).toMatchObject({ text: answer, sources: evidence })
})

it('uses the unverified fallback when web search provides no supporting references', async () => {
  const response = await POST(makeReq({ message: 'What is the university application deadline?', sessionId: VALID_SESSION }))

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ text: 'I couldn’t verify that from the available sources.' })
})

it('keeps the student’s question and reports when the web provider is unavailable', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const sendMessage = vi.fn().mockRejectedValue(Object.assign(new Error('Gemini quota exceeded'), { status: 429 }))
  mockGetGenerativeModel.mockReturnValue({ startChat: () => ({ sendMessage }) })

  const response = await POST(makeReq({ message: 'What is the university application deadline?', sessionId: VALID_SESSION }))

  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ code: 'AI_WEB_UNAVAILABLE', messageSaved: true })
  expect(vi.mocked(publishSession).mock.lastCall?.[1].messages.map(({ role }) => role)).toEqual(['guest'])
})
