import { afterEach, describe, it, expect, vi } from 'vitest'
import { redis, SOURCES_KEY } from '@/lib/redis'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('redis key constants', () => {
  it('SOURCES_KEY', () => {
    expect(SOURCES_KEY).toBe('sources:list')
  })
})

it('uses Upstash aliases when the primary Redis settings are blank', async () => {
  const aliasUrl = 'https://redis-alias.example.test'
  const aliasToken = 'fixture-alias-token'
  vi.stubEnv('KV_REST_API_URL', '')
  vi.stubEnv('KV_REST_API_TOKEN', '')
  vi.stubEnv('UPSTASH_REDIS_REST_URL', aliasUrl)
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', aliasToken)
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json([{ result: Buffer.from('catalog').toString('base64') }]))
    .mockResolvedValueOnce(Response.json([{ result: Buffer.from('cached reply').toString('base64') }]))
    .mockResolvedValueOnce(Response.json({ result: [Buffer.from('0').toString('base64'), []] }))
  vi.stubGlobal('fetch', fetch)
  vi.resetModules()

  const { redis: appRedis } = await import('@/lib/redis')
  const { answerCacheRedis } = await import('@/lib/workspace/answer-cache-storage.mjs')
  const { readLegacySuperAdmin } = await import('../../scripts/migrate-super-admin.mjs')

  await expect(appRedis.get('catalog-fixture')).resolves.toBe('catalog')
  const cache = answerCacheRedis()
  expect(cache).not.toBeNull()
  await expect(cache!.get('answer-fixture')).resolves.toBe('cached reply')
  await expect(readLegacySuperAdmin({
    ADMIN_USERNAME: 'fixture-admin',
    ADMIN_PASSWORD_HASH: 'a'.repeat(64),
    KV_REST_API_URL: '',
    KV_REST_API_TOKEN: '',
    UPSTASH_REDIS_REST_URL: aliasUrl,
    UPSTASH_REDIS_REST_TOKEN: aliasToken,
  }, [])).resolves.toMatchObject({ username: 'fixture-admin', passkeys: [] })

  expect(fetch.mock.calls.map(([url, init]) => ({
    endpoint: new URL(String(url)).origin,
    authorization: new Headers(init?.headers).get('authorization'),
  }))).toEqual(Array.from({ length: 3 }, () => ({
    endpoint: aliasUrl,
    authorization: 'Bearer ' + aliasToken,
  })))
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
