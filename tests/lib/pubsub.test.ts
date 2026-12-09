import { describe, it, expect, vi, beforeEach } from 'vitest'
import Redis from 'ioredis'

const mockIoredisCtor = vi.hoisted(() => vi.fn())

vi.mock('ioredis', () => ({
  default: class {
    constructor(...args: unknown[]) {
      mockIoredisCtor(...args)
    }
  },
}))

import { createSubscriber } from '@/lib/pubsub'

beforeEach(() => {
  mockIoredisCtor.mockClear()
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
