import { afterEach, describe, it, expect, vi } from 'vitest'
import { redis, SOURCES_KEY } from '@/lib/redis'

afterEach(() => vi.unstubAllGlobals())

describe('redis key constants', () => {
  it('SOURCES_KEY', () => {
    expect(SOURCES_KEY).toBe('sources:list')
  })
})

it('retries a lost read once using the installed Redis SDK', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('Lost response'))
    .mockImplementation(async () => Response.json([{ result: null }]))
  vi.stubGlobal('fetch', fetch)

  await expect(redis.get('test-key')).resolves.toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('never reissues a counter script or consumes a one-time key again after a lost response', async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError('Lost response'))
  vi.stubGlobal('fetch', fetch)

  await expect(redis.eval('return 1', ['test-counter'], [])).rejects.toMatchObject({ issue: 'temporary', outcomeUnknown: true })
  expect(fetch).toHaveBeenCalledTimes(1)
  await expect(redis.getdel('test-challenge')).rejects.toMatchObject({ issue: 'temporary', outcomeUnknown: true })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps provider credentials and Redis command arguments out of an error response', async () => {
  const fetch = vi.fn().mockImplementation(async () => Response.json({ error: 'WRONGPASS private diagnostics' }, { status: 401 }))
  vi.stubGlobal('fetch', fetch)

  await expect(redis.get('private-key')).rejects.toMatchObject({ issue: 'configuration', message: 'Redis operation failed' })
  expect(fetch).toHaveBeenCalledOnce()
})
