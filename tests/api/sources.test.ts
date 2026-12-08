import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import type { SourceEntry } from '@/lib/types';
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth';

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule());
import { verifyAdminToken } from '@/lib/admin-auth';

const { list, get, set, evaluate, index, indexChunks, remove } = vi.hoisted(() => {
  const list: SourceEntry[] = [];
  return {
    list,
    get: vi.fn(() => [...list]),
    set: vi.fn(),
    evaluate: vi.fn(async (_script: string, [key]: string[], [action, filename, entry]: string[]) => {
      if (key.startsWith('parse:')) return 0;
      if (key.startsWith('pdf:')) return 1;
      if (action !== 'add') throw new Error('Unexpected catalog action');
      if (list.some(source => source.filename === filename)) return 2;
      list.push(JSON.parse(entry));
      return 1;
    }),
    index: vi.fn(),
    indexChunks: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('@/lib/vector', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/vector')>(), indexSource: index, indexSourceChunks: indexChunks, deleteSourceVectors: remove,
}));
vi.mock('@/lib/redis', () => ({
  redis: { get, set, eval: evaluate, del: vi.fn() }, SOURCES_KEY: 'sources:list',
}));

import { GET, POST } from '@/app/api/sources/route';
import { POST as postPdf } from '@/app/api/sources/pdf/route';

function makeReq(csv: string, filename = 'test.csv') {
  return upload({ csv, filename });
}

function upload(body: object, path = '/api/sources') {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'admin_token=t' },
    body: JSON.stringify(body),
  });
}

function llamaResult(result: object) {
  return vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, ...result }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
}

const csv = 'Program,Length\nDesign,3 years';
const spreadsheet = { filename: 'courses.csv', file: Buffer.from(csv).toString('base64'), response: 'changes' };
const tableResult = { items: { pages: [{ page_number: 1, success: true, items: [
  { type: 'table', rows: [['Program', 'Length'], ['Design', '3 years']] },
] }] } };

beforeEach(() => {
  vi.clearAllMocks();
  list.length = 0;
  vi.mocked(verifyAdminToken).mockResolvedValue(true);
  index.mockResolvedValue(1);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('platform source uploads', () => {
  it('lists existing sources without exposing the stored sheets', async () => {
    list.push({ id: 'old', filename: 'old.csv', rowCount: 2, uploadedAt: '2026-12-01', chunkCount: 1 });
    expect(await (await GET()).json()).toEqual(list);
  });

  it('rejects unauthenticated writes', async () => {
    vi.mocked(verifyAdminToken).mockResolvedValue(false);
    expect((await POST(makeReq('Name,Age\nAlice,30'))).status).toBe(401);
    expect(index).not.toHaveBeenCalled();
  });

  it('preserves quoted values in the catalog copy and indexes the same workbook data', async () => {
    const response = await POST(makeReq('# Sheet: Programs\nProgram,Notes\nMBA,"Study in Bristol, UK"\n\n# Sheet: Fees\nProgram,Cost\nMBA,50000', 'workbook.xlsx'));
    expect(response.status).toBe(200);
    const [source] = await response.json();
    expect(source).toMatchObject({ rowCount: 2, parsed: true, enabled: true });
    expect(set).toHaveBeenCalledWith(`sources:sheets:${source.id}`, [
      { name: 'Programs', headers: ['Program', 'Notes'], rows: [['MBA', 'Study in Bristol, UK']] },
      { name: 'Fees', headers: ['Program', 'Cost'], rows: [['MBA', '50000']] },
    ]);
    expect(index.mock.calls[0][2]).toContain('"MBA","Study in Bristol, UK"');
  });

  it('rejects a header-only file before creating a source', async () => {
    expect((await POST(makeReq('Name,Age'))).status).toBe(400);
    expect(set).not.toHaveBeenCalled();
  });

  it('does not publish a source when indexing fails', async () => {
    index.mockRejectedValueOnce(new Error('index unavailable'));
    expect((await POST(makeReq('Name,Age\nAlice,30'))).status).toBe(503);
    expect(evaluate).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
  });

  it('parses raw spreadsheets by default and never signals fallback after indexing starts', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    const provider = llamaResult(tableResult);
    vi.stubGlobal('fetch', provider);
    index.mockRejectedValueOnce(new Error('index unavailable'));

    const response = await POST(upload(spreadsheet));

    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty('spreadsheetFallback');
    expect(provider).toHaveBeenCalledWith(expect.stringMatching(/expand=items/), expect.anything());
    expect(index).toHaveBeenCalledOnce();
    expect(list).toHaveLength(0);
  });

  it('offers the standard importer before any writes when LlamaParse reaches its limit', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 })));
    const response = await POST(upload(spreadsheet));

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ spreadsheetFallback: true });
    expect(set).not.toHaveBeenCalled();
    expect(index).not.toHaveBeenCalled();

    expect((await POST(makeReq(csv, spreadsheet.filename))).status).toBe(200);
    expect(list).toHaveLength(1);
    expect(index).toHaveBeenCalledOnce();
  });

  it('keeps larger catalog spreadsheets eligible for the existing importer', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    const csv = `Program,Length\n${'Design,3 years\n'.repeat(501)}`;
    const response = await POST(upload({ ...spreadsheet, file: Buffer.from(csv).toString('base64') }));

    expect(await response.json()).toMatchObject({ spreadsheetFallback: true });
    expect(set).not.toHaveBeenCalled();
    expect((await POST(makeReq(csv, spreadsheet.filename))).status).toBe(200);
    expect(list[0].rowCount).toBe(501);
  });

  it('indexes catalog PDFs with page labels and reserves the shared PDF allowance', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    vi.stubGlobal('fetch', llamaResult({ markdown: { pages: [{ page_number: 1, success: true, markdown: 'Apply by 15 October.' }] } }));
    const document = await PDFDocument.create();
    document.addPage();
    const body = { filename: 'admissions.pdf', file: Buffer.from(await document.save()).toString('base64') };

    const response = await postPdf(upload(body, '/api/sources/pdf'));

    expect(response.status).toBe(201);
    const source = await response.json();
    expect(source).toMatchObject({ filename: body.filename, pageCount: 1, chunkCount: 1, parsed: true, enabled: true });
    expect(evaluate).toHaveBeenCalledWith(expect.any(String), [expect.stringMatching(/^pdf:\{workspace-import\}:month:/)], [1, 3000]);
    expect(set).toHaveBeenCalledWith(`sources:sheets:${source.id}`, [{ name: 'Page 1', headers: ['Content'], rows: [['Apply by 15 October.']] }]);
    expect(indexChunks).toHaveBeenCalledWith(source.id, ['Page 1\nApply by 15 October.']);
  });

  it('blocks unauthorized PDF uploads and stops when LlamaParse is unavailable', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', '');
    const body = { filename: 'admissions.pdf' };
    vi.mocked(verifyAdminToken).mockResolvedValueOnce(false);
    expect((await postPdf(upload(body, '/api/sources/pdf'))).status).toBe(401);

    const response = await postPdf(upload(body, '/api/sources/pdf'));
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty('spreadsheetFallback');
    expect(set).not.toHaveBeenCalled();
    expect(indexChunks).not.toHaveBeenCalled();
  });
});
