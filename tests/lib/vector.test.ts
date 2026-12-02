import { describe, it, expect, vi, beforeEach } from 'vitest'

const vectorMocks = vi.hoisted(() => ({
  upsert: vi.fn().mockResolvedValue(undefined),
  delete: vi.fn().mockResolvedValue(undefined),
  query:  vi.fn().mockResolvedValue([]),
}))

vi.mock('@upstash/vector', () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Index: vi.fn(function () { return vectorMocks as any }),
}))

import {
  chunkCsv, VECTOR_CHUNK_SIZE,
  indexSource, deleteSourceVectors, queryRelevantChunks, VECTOR_MIN_SCORE,
} from '@/lib/vector'

beforeEach(() => {
  vectorMocks.upsert.mockReset().mockResolvedValue(undefined)
  vectorMocks.delete.mockReset().mockResolvedValue(undefined)
  vectorMocks.query.mockReset().mockResolvedValue([])
})

describe('chunkCsv — flat CSV', () => {
  it('returns empty array for empty input', () => {
    expect(chunkCsv('', 'test.csv')).toEqual([])
  })

  it('returns empty array for header-only CSV (1 line)', () => {
    expect(chunkCsv('Name,Age', 'test.csv')).toEqual([])
  })

  it('each flat chunk starts directly with the header row', () => {
    const csv = 'A,B\n1,2'
    const [chunk] = chunkCsv(csv, 'my-file.csv')
    expect(chunk.startsWith('A,B\n')).toBe(true)
    expect(chunk).not.toContain('File:')
  })
})

describe('chunkCsv — row preservation', () => {
  it.each([
    { count: 4, sizes: [4] },
    { count: 5, sizes: [5] },
    { count: 6, sizes: [5, 1] },
    { count: 10, sizes: [5, 5] },
    { count: 11, sizes: [5, 5, 1] },
  ])('preserves $count data rows exactly once across chunk boundaries', ({ count, sizes }) => {
    const rows = Array.from({ length: count }, (_, i) => 'Row' + i + ',' + i)
    const chunks = chunkCsv(['Name,Num', ...rows].join('\n'), 'boundaries.csv')
    const parsed = chunks.map((chunk) => chunk.split('\n'))
    expect(parsed.map((lines) => lines[0])).toEqual(sizes.map(() => 'Name,Num'))
    expect(parsed.map((lines) => lines.length - 1)).toEqual(sizes)
    expect(parsed.flatMap((lines) => lines.slice(1))).toEqual(rows)
  })
})

describe('chunkCsv — multi-sheet format', () => {
  it('skips sheet sections with fewer than 3 lines', () => {
    const tiny = '# Sheet: Empty\nHeader\n# Sheet: Real\nName,Val\nAlice,1'
    const chunks = chunkCsv(tiny, 'test.xlsx')
    const emptyChunks = chunks.filter((c) => c.includes('Sheet: Empty'))
    expect(emptyChunks).toHaveLength(0)
    const realChunks = chunks.filter((c) => c.includes('Sheet: Real'))
    expect(realChunks.length).toBeGreaterThan(0)
  })
})

describe('indexSource', () => {
  it('returns 0 and does not call upsert for an empty CSV', async () => {
    const count = await indexSource('src-1', 'empty.csv', '')
    expect(count).toBe(0)
    expect(vectorMocks.upsert).not.toHaveBeenCalled()
  })

  it('calls upsert with the correct id/data/metadata for each chunk', async () => {
    const csv = 'Name,Age\nAlice,30\nBob,25'
    const count = await indexSource('src-3', 'data.csv', csv)
    expect(count).toBe(1)
    expect(vectorMocks.upsert).toHaveBeenCalledOnce()
    const [items] = vectorMocks.upsert.mock.calls[0] as [Array<{ id: string; data: string; metadata: { sourceId: string; text: string } }>]
    expect(items[0].id).toBe('src-3_chunk_0')
    expect(items[0].metadata.sourceId).toBe('src-3')
    expect(items[0].data).toBe('Name,Age\nAlice,30\nBob,25')
  })

  it('splits into multiple upsert batches of 10 when chunk count exceeds the batch size', async () => {
    // 55 data rows / VECTOR_CHUNK_SIZE(5) = 11 chunks -> batches of [10, 1]
    const rows = Array.from({ length: VECTOR_CHUNK_SIZE * 11 }, (_, i) => `R${i},${i}`)
    const csv = ['Name,Num', ...rows].join('\n')
    const count = await indexSource('src-5', 'huge.csv', csv)
    expect(count).toBe(11)
    expect(vectorMocks.upsert).toHaveBeenCalledTimes(2)
    const [firstBatch] = vectorMocks.upsert.mock.calls[0] as [unknown[]]
    const [secondBatch] = vectorMocks.upsert.mock.calls[1] as [unknown[]]
    expect(firstBatch).toHaveLength(10)
    expect(secondBatch).toHaveLength(1)
    const items = vectorMocks.upsert.mock.calls.flatMap(([batch]) => batch) as Array<{
      id: string; data: string; metadata: { sourceId: string; chunkIndex: number; text: string }
    }>
    expect(items.map((item) => item.id))
      .toEqual(Array.from({ length: 11 }, (_, i) => 'src-5_chunk_' + i))
    expect(items.flatMap((item) => item.data.split('\n').slice(1))).toEqual(rows)
    items.forEach((item, index) => {
      expect(item.data.split('\n')[0]).toBe('Name,Num')
      expect(item.metadata).toEqual({ sourceId: 'src-5', chunkIndex: index, text: item.data })
    })
  })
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

describe('queryRelevantChunks', () => {
  it('returns empty array when query returns no results', async () => {
    vectorMocks.query.mockResolvedValue([])
    const result = await queryRelevantChunks('test question')
    expect(result).toEqual([])
  })

  it('filters out results with score strictly below VECTOR_MIN_SCORE', async () => {
    vectorMocks.query.mockResolvedValue([
      { score: VECTOR_MIN_SCORE - 0.01, metadata: { text: 'below threshold' } },
    ])
    const result = await queryRelevantChunks('test')
    expect(result).toHaveLength(0)
  })

  it('includes results with score exactly equal to VECTOR_MIN_SCORE (>= threshold)', async () => {
    vectorMocks.query.mockResolvedValue([
      { score: VECTOR_MIN_SCORE, metadata: { text: 'at threshold' } },
    ])
    const result = await queryRelevantChunks('test')
    expect(result).toEqual([{ text: 'at threshold' }])
  })

  it('includes results with score above VECTOR_MIN_SCORE', async () => {
    vectorMocks.query.mockResolvedValue([
      { score: VECTOR_MIN_SCORE + 0.01, metadata: { text: 'relevant chunk', sourceId: 'uploaded-file', chunkIndex: 2 } },
    ])
    const result = await queryRelevantChunks('test')
    expect(result).toEqual([{ text: 'relevant chunk', sourceId: 'uploaded-file', chunkIndex: 2 }])
  })

  it('extracts text from metadata and filters falsy values', async () => {
    vectorMocks.query.mockResolvedValue([
      { score: 0.9, metadata: { text: 'good data' } },
      { score: 0.8, metadata: { text: '' } },
      { score: 0.7, metadata: {} },
    ])
    const result = await queryRelevantChunks('test')
    expect(result).toEqual([{ text: 'good data' }])
  })
})
