import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { utils, write } from 'xlsx';
import { POST } from '@/app/api/workspace/sources/route';
import { POST as postPdf } from '@/app/api/workspace/sources/pdf/route';
import { WorkspaceError } from '@/lib/workspace/error';
import { publishWorkspace } from '@/lib/workspace/events';

const { checkSlot, lockActive, save, index, reserve, provider, reservePdf, releasePdf } = vi.hoisted(() => ({
  checkSlot: vi.fn(), lockActive: vi.fn(), save: vi.fn(), index: vi.fn(), reserve: vi.fn(), provider: vi.fn(), reservePdf: vi.fn(), releasePdf: vi.fn(),
}));
const ownerId = '550e8400-e29b-41d4-a716-446655440000';
const expiresAt = new Date('2029-01-01');

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: () => ({ id: ownerId, expiresAt, email: '' }) }));
vi.mock('@/lib/workspace/db', () => ({ workspaceTransaction: (run: (client: unknown) => unknown) => run({}) }));
vi.mock('@/lib/workspace/source-upload', () => ({
  checkWorkspaceSourceSlot: checkSlot, lockActiveWorkspace: lockActive, saveWorkspaceUpload: save,
}));
vi.mock('@/lib/workspace/sources', () => ({ indexWorkspaceSource: index }));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: vi.fn(), workspaceEventOrigin: vi.fn() }));
vi.mock('@/lib/workspace/spreadsheet-budget', () => ({ reserveSpreadsheetCredits: reserve }));
vi.mock('@/lib/workspace/pdf-budget', () => ({ reservePdfPages: reservePdf, releasePdfImport: releasePdf }));

function upload(body: object) {
  return POST(new NextRequest('http://localhost/api/workspace/sources', {
    method: 'POST', headers: { 'x-uni-desk-workspace': ownerId }, body: JSON.stringify(body),
  }));
}

async function onePagePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  return Buffer.from(await pdf.save());
}

function uploadPdf(bytes: Buffer, metadata: { institution?: string } = {}) {
  return postPdf(new NextRequest('http://localhost/api/workspace/sources/pdf', {
    method: 'POST', headers: { 'x-uni-desk-workspace': ownerId },
    body: JSON.stringify({ filename: 'guide.pdf', file: bytes.toString('base64'), ...metadata }),
  }));
}

function completePdfParse() {
  provider.mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, markdown: { pages: [
      { page_number: 1, success: true, markdown: 'Applications close on 15 October.' },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
  vi.stubGlobal('fetch', provider);
  lockActive.mockResolvedValue({ maxExpiresAt: expiresAt });
  save.mockResolvedValue({ source: { id: 'source' }, rows: [] });
  reservePdf.mockResolvedValue('ok');
  releasePdf.mockResolvedValue(1);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('uses LlamaParse for Excel and saves the institution values from the workbook', async () => {
  const rows = [['Program', ' institution '], ['Design', 'Northstar College'], ['Computing', '']];
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Courses');
  const file = write(book, { type: 'base64', bookType: 'xlsx' });
  provider.mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, items: { pages: [
      { page_number: 1, success: true, items: [{ type: 'table', rows }] },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));

  expect((await upload({ filename: 'courses.xlsx', file, institution: 'Old form value' })).status).toBe(201);
  expect(reserve).toHaveBeenCalledWith(1, { ownerId, expiresAt });
  expect(save).toHaveBeenCalledWith({}, ownerId, 'courses.xlsx', [
    { name: 'Courses', headers: ['Program', ' institution '], rows: [['Design', 'Northstar College'], ['Computing', '']] },
  ], Buffer.from(file, 'base64').length);
  expect(index).toHaveBeenCalledOnce();
});

it('signals fallback without saving when the provider returns unusable tables', async () => {
  const csv = 'Program,Institution\nDesign,Northstar College\nComputing,Harbour University\nHistory,';
  const file = Buffer.from(csv).toString('base64');
  provider.mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, items: { pages: [
      { page_number: 1, success: true, items: [] },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));

  const response = await upload({ filename: 'courses.csv', file });
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ spreadsheetFallback: true });
  expect(save).not.toHaveBeenCalled();
  expect(index).not.toHaveBeenCalled();

  expect((await upload({ filename: 'courses.csv', csv, originalBytes: csv.length })).status).toBe(201);
  expect(save).toHaveBeenCalledExactlyOnceWith({}, ownerId, 'courses.csv', [{
    name: '', headers: ['Program', 'Institution'],
    rows: [['Design', 'Northstar College'], ['Computing', 'Harbour University'], ['History', '']],
  }], csv.length);
  expect(index).toHaveBeenCalledOnce();
});

it('rejects duplicate workspace uploads before spending credits or offering fallback', async () => {
  checkSlot.mockRejectedValueOnce(new WorkspaceError('A source with this filename already exists.', 409));
  const response = await upload({ filename: 'courses.csv', file: Buffer.from('Program,Length\nDesign,3 years').toString('base64') });

  expect(response.status).toBe(409);
  expect(await response.json()).not.toHaveProperty('spreadsheetFallback');
  expect(reserve).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('saves PDF excerpts without an institution from the old form', async () => {
  const bytes = await onePagePdf();
  completePdfParse();
  const response = await uploadPdf(bytes, { institution: 'Old form value' });

  expect(response.status).toBe(201);
  expect(save).toHaveBeenCalledExactlyOnceWith({}, ownerId, 'guide.pdf', [{
    name: 'Page 1', headers: ['Content'], rows: [['Applications close on 15 October.']],
  }], bytes.length);
  expect(releasePdf).toHaveBeenCalledExactlyOnceWith(ownerId, reservePdf.mock.calls[0][1]);
});

it('releases the PDF reservation without saving when the workspace expires during parsing', async () => {
  completePdfParse();
  lockActive.mockResolvedValueOnce({ maxExpiresAt: expiresAt })
    .mockRejectedValueOnce(new WorkspaceError('This workspace has expired.', 401));

  const response = await uploadPdf(await onePagePdf());

  expect(response.status).toBe(401);
  expect(save).not.toHaveBeenCalled();
  expect(index).not.toHaveBeenCalled();
  expect(publishWorkspace).not.toHaveBeenCalled();
  expect(releasePdf).toHaveBeenCalledExactlyOnceWith(ownerId, reservePdf.mock.calls[0][1]);
});

it('ends a PDF upload cleanly when provider credits are unavailable', async () => {
  provider.mockResolvedValueOnce(new Response(null, { status: 402 }));

  const response = await uploadPdf(await onePagePdf());

  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ error: 'File processing credits are unavailable. Try again later.' });
  expect(provider).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
  expect(index).not.toHaveBeenCalled();
  expect(releasePdf).toHaveBeenCalledWith(ownerId, reservePdf.mock.calls[0][1]);
});
