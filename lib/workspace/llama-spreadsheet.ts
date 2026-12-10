import { read, utils, type CellObject } from 'xlsx';
import { WORKSPACE_MAX_UPLOAD_BYTES, WORKSPACE_MAX_SOURCE_ROWS, type WorkspaceSheet } from './contracts';
import { WorkspaceError } from './error';
import { parseWithLlama } from './llama-parse';

const mimeTypes = {
  csv: 'text/csv',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

export function isSpreadsheetFilename(filename: string) {
  return /\.(csv|xls|xlsx)$/i.test(filename);
}

export class LlamaSpreadsheetLimitError extends WorkspaceError {}

export function readLlamaSpreadsheet(filename: string, file: unknown) {
  if (!isSpreadsheetFilename(filename) || typeof file !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(file)) {
    throw new WorkspaceError('Choose a CSV or Excel file.', 400);
  }
  const bytes = Buffer.from(file, 'base64');
  if (bytes.length > WORKSPACE_MAX_UPLOAD_BYTES) throw new LlamaSpreadsheetLimitError('Choose a spreadsheet that is 256 KB or smaller.', 413);
  const extension = filename.split('.').at(-1)!.toLowerCase() as keyof typeof mimeTypes;
  const mime = mimeTypes[extension];
  let workbook;
  try {
    const content = extension === 'csv' ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : bytes;
    if (typeof content === 'string' && (content.includes('\0') || /^\s*(?:%PDF-|<\?xml|<html)/i.test(content))) {
      throw new Error('Invalid CSV');
    }
    if (extension === 'xlsx' && bytes.subarray(0, 4).toString('hex') !== '504b0304') throw new Error('Invalid Excel workbook');
    if (extension === 'xls' && bytes.subarray(0, 8).toString('hex') !== 'd0cf11e0a1b11ae1' && ![0x09, 0x0209, 0x0409, 0x0809].includes(bytes.length > 1 ? bytes.readUInt16LE(0) : -1)) {
      throw new Error('Invalid legacy Excel workbook');
    }
    workbook = read(content, {
      type: typeof content === 'string' ? 'string' : 'buffer', sheetRows: WORKSPACE_MAX_SOURCE_ROWS + 2,
      ...(extension === 'csv' ? { raw: true, codepage: 65001, FS: ',' } : {}),
    });
  } catch {
    throw new WorkspaceError('Could not read this spreadsheet. Check the file and try again.', 400);
  }
  const names: string[] = [];
  let rowCount = 0;
  let credits = 0;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    const range = sheet['!fullref'] ?? sheet['!ref'];
    if (!range) continue;
    const bounds = utils.decode_range(range);
    const height = bounds.e.r - bounds.s.r + 1;
    rowCount += height - 1;
    if (rowCount > WORKSPACE_MAX_SOURCE_ROWS) {
      throw new LlamaSpreadsheetLimitError(`Use at most ${WORKSPACE_MAX_SOURCE_ROWS} data rows per file.`, 400);
    }
    const cells = Object.entries(sheet).filter(([address, value]) =>
      /^[A-Z]+\d+$/.test(address) && ((value as CellObject).v != null || Boolean((value as CellObject).f)));
    if (!cells.length) continue;
    names.push(name);
    const firstRow = cells.filter(([address]) => utils.decode_cell(address).r === bounds.s.r).length;
    // Reserve enough for any repeated header rows across split output.
    credits += Math.max(1, Math.ceil((cells.length + firstRow * (height - 1)) / 20_000));
  }
  if (!names.length) throw new WorkspaceError('Add some rows of data before importing this file.', 400);
  return { bytes, extension, mime, names, credits };
}

type Item = { type: string; rows?: (string | number | null)[][] };
type SpreadsheetResult = {
  job?: { status?: string };
  items?: { pages?: { page_number: number; success: boolean; items?: Item[] }[] };
};

export function parseLlamaSpreadsheet(apiKey: string, input: ReturnType<typeof readLlamaSpreadsheet>) {
  return parseWithLlama(apiKey, input.bytes, `source.${input.extension}`, input.mime, 'spreadsheet', 'items', {
    input_options: { spreadsheet: { detect_sub_tables_in_sheets: true, include_hidden_sheets: true } },
  }, (result: SpreadsheetResult): WorkspaceSheet[] => {
    const pages = result.items?.pages;
    if (!Array.isArray(pages) || pages.length !== input.names.length || pages.some((page, index) => !page.success || page.page_number !== index + 1)) {
      throw new WorkspaceError('Could not match the extracted tables to the sheets. Try the standard importer or split the workbook.', 422);
    }
    const pageSheets = pages.map((page, index) => {
      const tables = (page.items ?? []).filter(item => item.type === 'table' && (item.rows?.length ?? 0) > 1);
      return tables.map(({ rows }, table) => {
        const [headers, ...data] = rows!.map(row => row.map(cell => String(cell ?? '').replace(/\0/g, '')));
        const sheet = input.extension === 'csv' ? '' : input.names[index];
        const name = (tables.length > 1 ? `${sheet || 'CSV'} · Table ${table + 1}` : sheet);
        return { name, headers, rows: data.filter(row => row.some(cell => cell.trim())) };
      }).filter(sheet => sheet.rows.length);
    });
    if (pageSheets.some(sheets => sheets.length === 0)) {
      throw new WorkspaceError('LlamaParse did not return a usable table for every sheet.', 422);
    }
    const sheets = pageSheets.flat();
    const rows = sheets.reduce((total, sheet) => total + sheet.rows.length, 0);
    if (!rows || rows > WORKSPACE_MAX_SOURCE_ROWS || Buffer.byteLength(JSON.stringify(sheets)) > WORKSPACE_MAX_UPLOAD_BYTES) {
      throw new WorkspaceError('LlamaParse did not return usable tables within the upload limits. Try the standard importer or use a smaller file.', 422);
    }
    return sheets;
  });
}
