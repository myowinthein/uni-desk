import { PDFDocument } from 'pdf-lib';
import { setTimeout as delay } from 'node:timers/promises';
import { WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, type WorkspaceSheet } from './contracts';
import { WorkspaceError } from './http';

const llamaOrigin = 'https://api.cloud.llamaindex.ai';
const filesPath = '/api/v1/beta/files';
const parsePath = '/api/v2/parse';
const pdfChunkLength = 700;
const maxPageText = 30_000;

export async function readWorkspacePdf(file: unknown) {
  if (typeof file !== 'string' || !file || !/^[A-Za-z0-9+/]+={0,2}$/.test(file)) {
    throw new WorkspaceError('Choose a valid PDF file.', 400);
  }
  const bytes = Buffer.from(file, 'base64');
  if (bytes.length > WORKSPACE_MAX_PDF_BYTES) throw new WorkspaceError('Choose a PDF under 2 MB.', 413);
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

async function llamaRequest<T>(apiKey: string, path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${apiKey}`);
  const response = await fetch(`${llamaOrigin}${path}`, { ...init, headers, cache: 'no-store', redirect: 'error' });
  if (response.status === 402 || response.status === 429) {
    throw new WorkspaceError('PDF processing has reached its usage limit. Try later or upload a spreadsheet.', 429);
  }
  if (!response.ok) throw new WorkspaceError('PDF processing is temporarily unavailable. Try again or upload a spreadsheet.', 503);
  return await response.json() as T;
}

async function disposeParse(apiKey: string, file: string, job: string | undefined, finished: boolean) {
  const discard = async (path: string, method: string) => {
    const response = await fetch(`${llamaOrigin}${path}`, {
      method, headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(3000), redirect: 'error', cache: 'no-store',
    }).catch(() => null);
    return Boolean(response?.ok || response?.status === 404);
  };
  if (job && !finished) await discard(`${job}/cancel`, 'POST');
  const removed = await Promise.all([discard(file, 'DELETE'), job ? discard(job, 'DELETE') : true]);
  if (removed.includes(false)) console.warn('LlamaParse did not confirm cleanup of a temporary PDF import.');
}

export async function parseWorkspacePdf(apiKey: string, bytes: Uint8Array, pageCount: number) {
  const signal = AbortSignal.timeout(40_000);
  let file: string | undefined;
  let job: string | undefined;
  let finished = false;
  try {
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }), 'workspace-source.pdf');
    form.set('purpose', 'parse');
    const upload = await llamaRequest<{ id?: string }>(apiKey, filesPath, { method: 'POST', body: form, signal });
    if (!upload.id) throw new Error('Missing file ID');
    file = `${filesPath}/${encodeURIComponent(upload.id)}`;
    const created = await llamaRequest<{ id?: string }>(apiKey, parsePath, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({
        file_id: upload.id, tier: 'cost_effective', version: 'latest', disable_cache: true,
        page_ranges: { max_pages: pageCount },
        processing_control: { timeouts: { base_in_seconds: 36, extra_time_per_page_in_seconds: 1 } },
      }),
    });
    if (!created.id) throw new Error('Missing job ID');
    job = `${parsePath}/${encodeURIComponent(created.id)}`;
    while (true) {
      const result = await llamaRequest<ParseResult>(apiKey, `${job}?expand=markdown`, { signal });
      const status = result.job?.status;
      if (status === 'COMPLETED') {
        finished = true;
        return pdfSheets(result, pageCount);
      }
      if (status !== 'PENDING' && status !== 'RUNNING') {
        finished = true;
        throw new WorkspaceError('Could not read this PDF. Try another copy or upload a spreadsheet.', 422);
      }
      await delay(1000, undefined, { signal });
    }
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    if (signal.aborted) throw new WorkspaceError('Processing this PDF took too long. Try a shorter PDF or upload a spreadsheet.', 504);
    throw new WorkspaceError('PDF processing is temporarily unavailable. Try again or upload a spreadsheet.', 503);
  } finally {
    if (file) await disposeParse(apiKey, file, job, finished);
  }
}
