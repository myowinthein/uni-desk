import { PDFDocument } from 'pdf-lib';
import { WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, type WorkspaceSheet } from './contracts';
import { WorkspaceError } from './error';
import { parseWithLlama } from './llama-parse';

const pdfChunkLength = 700;
const maxPageText = 30_000;

export async function readWorkspacePdf(file: unknown) {
  if (typeof file !== 'string' || !file || !/^[A-Za-z0-9+/]+={0,2}$/.test(file)) {
    throw new WorkspaceError('Choose a valid PDF file.', 400);
  }
  const bytes = Buffer.from(file, 'base64');
  if (bytes.length > WORKSPACE_MAX_PDF_BYTES) throw new WorkspaceError('Choose a PDF that is 2 MB or smaller.', 413);
  if (!bytes.subarray(0, 8).toString('ascii').startsWith('%PDF-')) throw new WorkspaceError('Choose a valid PDF file.', 400);
  let pageCount: number;
  try {
    const document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    pageCount = document.getPageCount();
  } catch {
    throw new WorkspaceError('Choose a readable PDF that opens without a password.', 400);
  }
  if (!pageCount || pageCount > WORKSPACE_MAX_PDF_PAGES) {
    throw new WorkspaceError(`Choose a PDF with 1–${WORKSPACE_MAX_PDF_PAGES} pages.`, 400);
  }
  return { bytes, pageCount };
}

function splitPage(text: string): string[][] {
  const rows: string[][] = [];
  let remaining = text.trim();
  while (remaining.length > pdfChunkLength) {
    const line = remaining.lastIndexOf('\n', pdfChunkLength);
    const word = remaining.lastIndexOf(' ', pdfChunkLength);
    const end = line >= 350 ? line : word >= 350 ? word : pdfChunkLength;
    rows.push([remaining.slice(0, end).trim()]);
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining) rows.push([remaining]);
  return rows;
}

type Page = { page_number?: number; success?: boolean; markdown?: string };
type ParseResult = { job?: { status?: string }; markdown?: { pages?: Page[] } };

function pdfSheets(result: ParseResult, expectedPageCount: number): WorkspaceSheet[] {
  const pages = result.markdown?.pages;
  if (!Array.isArray(pages) || pages.length !== expectedPageCount) {
    throw new WorkspaceError('Some PDF pages could not be read. Try a clearer or shorter copy.', 422);
  }
  const ordered = pages.slice().sort((a, b) => Number(a.page_number) - Number(b.page_number));
  const sheets = ordered.map(({ page_number, success, markdown }, index) => {
    if (page_number !== index + 1 || !success || typeof markdown !== 'string') {
      throw new WorkspaceError('Some PDF pages could not be read. Try a clearer or shorter copy.', 422);
    }
    if (markdown.length > maxPageText) throw new WorkspaceError('This PDF contains too much text on a page. Try a shorter extract.', 422);
    return { name: `Page ${page_number}`, headers: ['Content'], rows: splitPage(markdown.replace(/\0/g, '')) };
  });
  if (!sheets.some(sheet => sheet.rows.length)) throw new WorkspaceError('No readable text was found in this PDF.', 422);
  return sheets;
}


export function parseWorkspacePdf(apiKey: string, bytes: Uint8Array, pageCount: number) {
  return parseWithLlama(apiKey, bytes, 'workspace-source.pdf', 'application/pdf', 'PDF', 'markdown', {
    page_ranges: { max_pages: pageCount },
    processing_control: { timeouts: { base_in_seconds: 36, extra_time_per_page_in_seconds: 1 } },
  }, (result: ParseResult) => pdfSheets(result, pageCount));
}
