import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { readSpreadsheetAsCsv, xlsxToCSV } from '@/lib/xlsx-utils'

function makeWb(sheets: Record<string, unknown[][]>) {
  const wb = XLSX.utils.book_new()
  for (const [name, data] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), name)
  }
  return wb
}

describe('xlsxToCSV — multi-sheet output', () => {
  it('skips sheets with only a header row', () => {
    const wb = makeWb({
      Tiny:  [['Only Header']], // 1 row → skip
      Large: [['Name', 'Age'], ['Alice', '30'], ['Bob', '25']],
    })
    const result = xlsxToCSV(XLSX, wb)
    expect(result).not.toContain('# Sheet: Tiny')
    expect(result).toContain('# Sheet: Large')
  })

  it('includes data rows under the section header', () => {
    const wb = makeWb({ Info: [['Name', 'Country'], ['Alice', 'USA'], ['Bob', 'UK']] })
    const result = xlsxToCSV(XLSX, wb)
    expect(result).toContain('Alice,USA')
    expect(result).toContain('Bob,UK')
  })

  it('preserves a sheet with one data row in both upload fallbacks', async () => {
    const wb = makeWb({ Admissions: [['Institution', 'Program'], [], ['Brackenford University', 'Computer Science']] })
    const file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], 'admissions.xlsx')
    const expected = '# Sheet: Admissions\nInstitution,Program\nBrackenford University,Computer Science'
    expect((await readSpreadsheetAsCsv(file)).trimEnd()).toBe(expected)
    expect(await readSpreadsheetAsCsv(file, { detectHeaders: true })).toBe(expected)
  })
})

describe('xlsxToCSV — header detection (headerScore / findHeaderIdx)', () => {
  it('prefers the row with the most non-empty string labels as header', () => {
    // Row 0: 3 numbers (bad header) → low score
    // Row 1: 3 strings (good header) → high score
    const wb = makeWb({
      Sheet1: [
        ['1', '2', '3'],
        ['Name', 'Email', 'Country'],
        ['Alice', 'a@b.com', 'USA'],
      ],
    })
    const result = xlsxToCSV(XLSX, wb)
    expect(result).toContain('Name,Email,Country')
    // Data row should follow, not "1,2,3"
    expect(result).not.toContain('\n1,2,3\n')
  })
})

describe('xlsxToCSV — two-row header merging (buildHeader)', () => {
  it('merges a parent label row with a sub-label row into "Parent: Sub"', () => {
    const wb = makeWb({
      Sheet1: [
        ['Contact Info', '', 'Score'],
        ['Name', 'Email', ''],
        ['Alice', 'alice@example.com', '95'],
        ['Bob', 'bob@example.com', '88'],
      ],
    })
    const result = xlsxToCSV(XLSX, wb)
    expect(result).toContain('Contact Info: Name,Contact Info: Email,Score')
    expect(result).toContain('Alice,alice@example.com,95')
  })
})

describe('xlsxToCSV — null column elimination', () => {
  it('drops columns where every row (including header) is empty', () => {
    // Column 1 is always empty
    const wb = makeWb({
      Sheet1: [
        ['Name', '',  'Country'],
        ['Alice', '', 'USA'],
        ['Bob',   '', 'UK'],
      ],
    })
    const result = xlsxToCSV(XLSX, wb)
    // The empty column should be eliminated
    expect(result).toContain('Name,Country')
    expect(result).not.toMatch(/Name,,Country/)
  })
})

it('keeps row boundaries and empty cells while normalizing workbook line breaks', () => {
  const wb = makeWb({
    Programs: [
      ['Name', 'Note', 'Years'],
      ['Arts, design', 'Say "hello"\nnext', '1'],
      ['Business', '', '2'],
    ],
    Fees: [['Course', 'Fee'], ['Arts', '100'], ['Business', '200']],
  })
  expect(xlsxToCSV(XLSX, wb)).toBe([
    '# Sheet: Programs',
    'Name,Note,Years',
    '"Arts, design","Say ""hello"" next",1',
    'Business,,2',
    '# Sheet: Fees',
    'Course,Fee',
    'Arts,100',
    'Business,200',
  ].join('\n'))
})
