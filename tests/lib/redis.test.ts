import { describe, it, expect, vi } from 'vitest'

vi.mock('@upstash/redis', () => ({
  Redis: class {
    constructor() {}
  },
}))

import { SOURCES_KEY } from '@/lib/redis'

describe('redis key constants', () => {
  it('SOURCES_KEY', () => {
    expect(SOURCES_KEY).toBe('sources:list')
  })
})
