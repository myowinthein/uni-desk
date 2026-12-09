import { describe, it, expect, vi, beforeEach } from 'vitest'

const vectorMocks = vi.hoisted(() => ({
  delete: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@upstash/vector', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Index: vi.fn(function () { return vectorMocks as any }),
}))

import { deleteSourceVectors } from '@/lib/vector'

beforeEach(() => {
  vectorMocks.delete.mockReset().mockResolvedValue(undefined)
})

describe('deleteSourceVectors', () => {
  it('calls delete with the correct list of chunk ids', async () => {
    await deleteSourceVectors('src-5', 3)
    expect(vectorMocks.delete).toHaveBeenCalledOnce()
    const [ids] = vectorMocks.delete.mock.calls[0] as [string[]]
    expect(ids).toEqual(['src-5_chunk_0', 'src-5_chunk_1', 'src-5_chunk_2'])
  })

  it('avoids sending a delete request when the source has no vectors', async () => {
    await deleteSourceVectors('src-6', 0)
    expect(vectorMocks.delete).not.toHaveBeenCalled()
  })
})
