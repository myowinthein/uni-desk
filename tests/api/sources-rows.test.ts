import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth'

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule())
import { verifyAdminToken } from '@/lib/admin-auth'
const mockVerify = vi.mocked(verifyAdminToken)

const mockFetch = vi.hoisted(() => vi.fn())
// Keep the real chunker/ID contract while preventing SDK network access.
vi.mock('@upstash/vector', () => ({
  Index: vi.fn(function () { return { fetch: mockFetch } }),
}))

const mockGet = vi.hoisted(() => vi.fn())
vi.mock('@/lib/redis', () => ({
  redis: { get: mockGet },
  SOURCES_KEY: 'sources:list',
}))

import { GET } from '@/app/api/sources/[id]/rows/route'
import * as XLSX from 'xlsx'
import { xlsxToCSV } from '@/lib/xlsx-utils'
import { chunkCsv } from '@/lib/vector'

const SOURCE_ID = 'src-123'

function makeReq(id = SOURCE_ID) {
  return new NextRequest(`http://localhost/api/sources/${id}/rows`, {
    headers: { Cookie: 'admin_token=t' },
  })
}

function makeParams(id = SOURCE_ID) {
  return { params: { id } }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockVerify.mockResolvedValue(true)
})

describe('GET /api/sources/[id]/rows — auth guard', () => {
  it('returns 401 when not authenticated', async () => {
    mockVerify.mockResolvedValue(false)
    const res = await GET(makeReq(), makeParams())
    expect(res.status).toBe(401)
  })
})

describe('GET /api/sources/[id]/rows — 404 for unknown source', () => {
  it('returns 404 when source id not found in stored sources', async () => {
    mockGet.mockResolvedValue([{ id: 'other-id', chunkCount: 2 }])
    mockFetch.mockResolvedValue([])
    const res = await GET(makeReq(), makeParams())
    expect(res.status).toBe(404)
  })
})

describe('GET /api/sources/[id]/rows — flat CSV dispatch', () => {
  it('returns type: flat with headers and rows', async () => {
    mockGet.mockResolvedValue([{ id: SOURCE_ID, chunkCount: 1 }])
    mockFetch.mockResolvedValue([{
      id: `${SOURCE_ID}_chunk_0`,
      metadata: { text: 'Name,Age\nAlice,30\nBob,25' },
    }])
    const res = await GET(makeReq(), makeParams())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.type).toBe('flat')
    expect(body.headers).toEqual(['Name', 'Age'])
    expect(body.rows).toContainEqual(['Alice', '30'])
    expect(body.rows).toContainEqual(['Bob', '25'])
  })
})

describe('GET /api/sources/[id]/rows — multi-sheet dispatch', () => {
  it('returns type: multi-sheet with named sheets', async () => {
    mockGet.mockResolvedValue([{ id: SOURCE_ID, chunkCount: 2 }])
    mockFetch.mockResolvedValue([
      {
        id: `${SOURCE_ID}_chunk_0`,
        metadata: { text: 'Sheet: Programs\nName,Duration\nMBA,2 years' },
      },
      {
        id: `${SOURCE_ID}_chunk_1`,
        metadata: { text: 'Sheet: Fees\nProgram,Cost\nMBA,50000' },
      },
    ])
    const res = await GET(makeReq(), makeParams())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.type).toBe('multi-sheet')
    expect(body.sheets).toHaveLength(2)
    const names = body.sheets.map((s: { name: string }) => s.name)
    expect(names).toContain('Programs')
    expect(names).toContain('Fees')
  })

  it('uses the catalog fetch date for a saved web page while preserving its stored rows', async () => {
    const website = { url: 'https://www.ox.ac.uk/admissions', title: 'Admissions', digest: 'original', fetchedAt: '2026-12-01' }
    const checkedAt = '2026-12-10'
    const sheet = { name: 'Admissions', headers: ['Content'], rows: [['Original page content']], website }
    mockGet.mockResolvedValueOnce([{ id: SOURCE_ID, parsed: true, website: { ...website, fetchedAt: checkedAt } }])
      .mockResolvedValueOnce([sheet])

    const response = await GET(makeReq(), makeParams())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ type: 'multi-sheet', sheets: [{ ...sheet, website: { ...website, fetchedAt: checkedAt } }] })
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('GET /api/sources/[id]/rows — parseCSVLine (via flat CSV chunks)', () => {
  function setupSource(text: string) {
    mockGet.mockResolvedValue([{ id: SOURCE_ID, chunkCount: 1 }])
    mockFetch.mockResolvedValue([{ id: `${SOURCE_ID}_chunk_0`, metadata: { text } }])
  }

  it('handles quoted fields containing commas', async () => {
    setupSource('Name,Value\n"Smith, John",100')
    const body = await (await GET(makeReq(), makeParams())).json()
    expect(body.rows[0][0]).toBe('Smith, John')
    expect(body.rows[0][1]).toBe('100')
  })

  it('handles escaped double quotes (doubled quotes inside quoted field)', async () => {
    setupSource('Note\n"say ""hello"""')
    const body = await (await GET(makeReq(), makeParams())).json()
    expect(body.rows[0][0]).toBe('say "hello"')
  })

  it('handles empty cells', async () => {
    setupSource('A,B,C\n1,,3')
    const body = await (await GET(makeReq(), makeParams())).json()
    expect(body.rows[0]).toEqual(['1', '', '3'])
  })

  it('skips chunks with fewer than 2 lines', async () => {
    setupSource('OnlyHeader')
    const body = await (await GET(makeReq(), makeParams())).json()
    expect(body.rows).toHaveLength(0)
  })
})

it('reconstructs accepted workbook rows exactly once across multiple chunks of the same sheet', async () => {
  const programs = [
    ['Arts, design', 'Say "hello"\nnext', '1'],
    ['Business', '', '2'],
    ['Computing', 'Lab', '3'],
    ['Science', 'Fieldwork', '4'],
    ['Maths', 'Seminars', '5'],
    ['Engineering', 'Project', '6'],
  ]
  const fees = [['Arts', '100'], ['Business', '200']]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['Name', 'Note', 'Years'], ...programs,
  ]), 'Programs')
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['Course', 'Fee'], ...fees,
  ]), 'Fees')
  const csv = xlsxToCSV(XLSX, workbook)
  const chunks = chunkCsv(csv, 'programs.xlsx')
  expect(chunks).toHaveLength(3)
  mockGet.mockResolvedValue([{ id: SOURCE_ID, chunkCount: 3 }])
  mockFetch.mockResolvedValue(chunks.map((text, i) => ({
    id: SOURCE_ID + '_chunk_' + i, metadata: { text },
  })))
  const response = await GET(makeReq(), makeParams())
  expect(response.status).toBe(200)
  expect(mockFetch).toHaveBeenCalledExactlyOnceWith([
    SOURCE_ID + '_chunk_0', SOURCE_ID + '_chunk_1', SOURCE_ID + '_chunk_2',
  ], { includeMetadata: true })
  expect(await response.json()).toEqual({
    type: 'multi-sheet',
    sheets: [
      {
        name: 'Programs', headers: ['Name', 'Note', 'Years'],
        rows: [
          ['Arts, design', 'Say "hello" next', '1'],
          ...programs.slice(1),
        ],
      },
      { name: 'Fees', headers: ['Course', 'Fee'], rows: fees },
    ],
  })
})
