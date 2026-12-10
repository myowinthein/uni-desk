import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { NextRequest } from 'next/server'

const mockCreateSubscriber = vi.hoisted(() => vi.fn())
vi.mock('@/lib/pubsub', () => ({ createSubscriber: mockCreateSubscriber }))

import { createChannelSSE } from '@/lib/sse'

const channel = 'synthetic:session:events'
const activeRequests: AbortController[] = []

function openStream(subscribe: () => Promise<unknown> = async () => undefined, authorize?: () => Promise<boolean>) {
  const subscriber = Object.assign(new EventEmitter(), {
    subscribe: vi.fn(subscribe),
    unsubscribe: vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  })
  mockCreateSubscriber.mockReturnValue(subscriber)
  const abort = new AbortController()
  activeRequests.push(abort)
  const req = new NextRequest('http://localhost/api/synthetic/stream', { signal: abort.signal })
  const response = createChannelSSE(channel, req, authorize)
  return { subscriber, abort, response }
}

beforeEach(() => {
  mockCreateSubscriber.mockReset()
})

afterEach(async () => {
  for (const request of activeRequests.splice(0)) request.abort()
  await Promise.resolve()
  vi.restoreAllMocks()
})

describe('createChannelSSE', () => {
  it('closes a revoked admin stream before delivering the next private update', async () => {
    const authorize = vi.fn().mockResolvedValue(true)
    const { subscriber, response } = openStream(undefined, authorize)
    const reader = response.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    authorize.mockResolvedValue(false)
    subscriber.emit('message', channel, '{"private":"conversation"}')
    expect(await reader.read()).toEqual({ value: undefined, done: true })
    expect(authorize).toHaveBeenCalledTimes(2)
    expect(subscriber.unsubscribe).toHaveBeenCalledOnce()
    reader.releaseLock()
  })

  it('handles a client abort while an authorization check is in flight', async () => {
    let finish!: (allowed: boolean) => void
    const authorize = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve }))
    const { abort, response } = openStream(undefined, authorize)
    const reader = response.body!.getReader()
    await vi.waitFor(() => expect(authorize).toHaveBeenCalledOnce())
    abort.abort()
    finish(true)
    expect(await reader.read()).toEqual({ value: undefined, done: true })
    reader.releaseLock()
  })

  it('opens an idle subscription and delivers ordered SSE frames without caching or buffering', async () => {
    const { subscriber, response } = openStream()
    expect(mockCreateSubscriber).toHaveBeenCalledOnce()
    expect(subscriber.subscribe).toHaveBeenCalledExactlyOnceWith(channel)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    expect(response.headers.get('cache-control')).toBe('private, no-store, no-transform')
    expect(response.headers.get('connection')).toBe('keep-alive')
    expect(response.headers.get('x-accel-buffering')).toBe('no')
    const reader = response.body!.getReader()
    const openingFrame = await reader.read()
    expect(openingFrame.done).toBe(false)
    expect(new TextDecoder().decode(openingFrame.value)).toBe('event: ready\ndata: {}\n\n')
    const messages = ['{"messages":[],"mode":"human"}', '{"typing":true}']
    for (const message of messages) subscriber.emit('message', channel, message)
    for (const message of messages) {
      const chunk = await reader.read()
      expect(chunk.done).toBe(false)
      expect(new TextDecoder().decode(chunk.value)).toBe('data: ' + message + '\n\n')
    }
    reader.releaseLock()
  })

  it('closes the stream on abort and disconnects after unsubscribe completes', async () => {
    const { subscriber, abort, response } = openStream()
    let finishUnsubscribe!: () => void
    subscriber.unsubscribe.mockReturnValue(new Promise<void>((resolve) => { finishUnsubscribe = resolve }))
    const reader = response.body!.getReader()
    abort.abort()
    expect(subscriber.unsubscribe).toHaveBeenCalledExactlyOnceWith()
    expect(await reader.read()).toEqual({ value: undefined, done: true })
    expect(subscriber.disconnect).not.toHaveBeenCalled()
    finishUnsubscribe()
    await vi.waitFor(() => expect(subscriber.disconnect).toHaveBeenCalledOnce())
    reader.releaseLock()
  })

  it('ends a stream when the subscription fails and logs a generic message', async () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { subscriber, response } = openStream(async () => { throw new Error('Synthetic private provider details') })
    const reader = response.body!.getReader()
    expect((await reader.read()).done).toBe(true)
    expect(subscriber.disconnect).toHaveBeenCalledOnce()
    expect(logged).toHaveBeenCalledWith('Workspace live updates disconnected')
    reader.releaseLock()
  })

  it('ends the browser stream when the Redis socket disconnects so the client can reconcile', async () => {
    const { subscriber, response } = openStream()
    const reader = response.body!.getReader()
    expect((await reader.read()).done).toBe(false)
    subscriber.emit('close')
    expect((await reader.read()).done).toBe(true)
    expect(subscriber.disconnect).toHaveBeenCalledOnce()
    expect(subscriber.unsubscribe).not.toHaveBeenCalled()
    reader.releaseLock()
  })
})
