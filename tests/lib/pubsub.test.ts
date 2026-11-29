import { describe, it, expect, vi, beforeEach } from 'vitest'
import Redis from 'ioredis'

const mockPublish = vi.hoisted(() => vi.fn().mockResolvedValue(0))

vi.mock('@/lib/redis', () => ({
  redis: { publish: mockPublish },
}))

const mockIoredisCtor = vi.hoisted(() => vi.fn())

vi.mock('ioredis', () => ({
  default: class {
    constructor(...args: unknown[]) {
      mockIoredisCtor(...args)
    }
  },
}))

import {
  publishSession,
  publishTyping,
  publishSessions,
  createSubscriber,
} from '@/lib/pubsub'

beforeEach(() => {
  mockPublish.mockClear()
  mockIoredisCtor.mockClear()
})

describe('publishSession', () => {
  it('publishes to the session channel with JSON payload', async () => {
    const messages = [{ role: 'guest' as const, text: 'hello', timestamp: '2024-01-01T00:00:00Z' }]
    await publishSession('sess-1', { messages, mode: 'ai' })
    expect(mockPublish).toHaveBeenCalledOnce()
    expect(mockPublish).toHaveBeenCalledWith(
      'session:sess-1:events',
      JSON.stringify({ messages, mode: 'ai' })
    )
  })

  it('includes the correct mode in the payload', async () => {
    await publishSession('sess-2', { messages: [], mode: 'human' })
    const [, payload] = mockPublish.mock.calls[0]
    expect(JSON.parse(payload)).toMatchObject({ mode: 'human' })
  })
})

describe('publishTyping', () => {
  it('publishes a typing indicator to the session channel', async () => {
    await publishTyping('sess-3')
    expect(mockPublish).toHaveBeenCalledWith(
      'session:sess-3:events',
      JSON.stringify({ typing: true })
    )
  })
})

describe('publishSessions', () => {
  it('publishes to the global admin sessions channel', async () => {
    await publishSessions()
    expect(mockPublish).toHaveBeenCalledWith('admin:sessions:events', 'update')
  })
})

describe('createSubscriber', () => {
  it('throws when REDIS_URL is not set', () => {
    const orig = process.env.REDIS_URL
    delete process.env.REDIS_URL
    try {
      expect(() => createSubscriber()).toThrow('Missing REDIS_URL')
    } finally {
      process.env.REDIS_URL = orig
    }
  })

  it('returns a subscriber constructed with REDIS_URL', () => {
    expect(createSubscriber()).toBeInstanceOf(Redis)
    expect(mockIoredisCtor).toHaveBeenCalledWith(process.env.REDIS_URL)
  })
})
