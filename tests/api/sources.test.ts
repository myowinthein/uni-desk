import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import type { SourceEntry } from '@/lib/types';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { readWorkspaceStarterSources } from '@/lib/workspace/starter-source';
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth';

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule());
import { verifyAdminToken } from '@/lib/admin-auth';

const { list, get, set, evaluate, del } = vi.hoisted(() => {
  const list: SourceEntry[] = [];
  return {
    list,
    get: vi.fn((_key: string): SourceEntry[] | WorkspaceSheet[] | null => [...list]),
    set: vi.fn(async () => 'OK'),
    del: vi.fn(async () => 1),
    evaluate: vi.fn(async (_script: string, [key]: string[], [action, filename, entry]: string[]) => {
      if (key.startsWith('parse:')) return 0;
      if (key.startsWith('pdf:')) return 1;
      if (action !== 'add') throw new Error('Unexpected catalog action');
      if (list.some(source => source.filename === filename)) return 2;
      list.push(JSON.parse(entry));
      return 1;
    }),
  };
});

vi.mock('@/lib/redis', () => ({
  redis: { get, set, eval: evaluate, del }, SOURCES_KEY: 'sources:list',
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
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('platform source uploads', () => {
  it('lists existing sources without exposing the stored sheets', async () => {
    list.push({ id: 'old', filename: 'old.csv', rowCount: 2, uploadedAt: '2026-12-01', chunkCount: 1 });
    expect(await (await GET()).json()).toEqual(list);
  });

  it('seeds workspaces from previously paused sources while skipping sources pending removal', async () => {
    const sheets = [{ name: '', headers: ['Program', 'Length'], rows: [['Design', '3 years']] }];
    const paused = { id: 'paused', filename: 'courses.csv', parsed: true, enabled: false,
      rowCount: 1, chunkCount: 0, uploadedAt: '2026-12-01' };
    list.push(paused, { ...paused, id: 'retired', filename: 'retired.csv', removing: true });
    get.mockImplementationOnce(() => [...list]).mockReturnValueOnce(sheets);

    expect(await readWorkspaceStarterSources()).toEqual([{ filename: 'courses.csv',
      sheets: [{ ...sheets[0], starterQuestions: ['How long is Design?'] }] }]);
    expect(get.mock.calls).toEqual([['sources:list'], ['sources:sheets:paused']]);
  });

  it('rejects unauthenticated writes', async () => {
    vi.mocked(verifyAdminToken).mockResolvedValue(false);
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    const request = upload(spreadsheet);
    expect((await POST(request)).status).toBe(401);
    expect(verifyAdminToken).toHaveBeenCalledExactlyOnceWith(request);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it('preserves quoted values in the catalog copy', async () => {
    const response = await POST(makeReq('# Sheet: Programs\nProgram,Notes\nMBA,"Study in Bristol, UK"\n\n# Sheet: Fees\nProgram,Cost\nMBA,50000', 'workbook.xlsx'));
    expect(response.status).toBe(200);
    const [source] = await response.json();
    expect(source).toMatchObject({ rowCount: 2, chunkCount: 0, parsed: true });
    expect(set).toHaveBeenCalledWith(`sources:sheets:${source.id}`, [
      { name: 'Programs', headers: ['Program', 'Notes'], rows: [['MBA', 'Study in Bristol, UK']],
        starterQuestions: [] },
      { name: 'Fees', headers: ['Program', 'Cost'], rows: [['MBA', '50000']] },
    ]);
  });

  it.each([
    { filename: '', csv },
    { filename: '   ', csv },
    { filename: 42, csv },
    { filename: 'notes.txt', csv },
    { filename: 'courses.csv', csv: '' },
    { filename: 'courses.csv', csv: '  ' },
    { filename: 'courses.csv', csv: ['Name,Age'] },
    { filename: 'courses.csv', csv: 'Name,Age' },
  ])('rejects invalid catalog input before touching storage (%j)', async body => {
    expect((await POST(upload(body))).status).toBe(400);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it('does not publish a source when catalog storage fails', async () => {
    set.mockRejectedValueOnce(new Error('catalog storage unavailable'));
    expect((await POST(makeReq('Name,Age\nAlice,30'))).status).toBe(503);
    expect(evaluate).not.toHaveBeenCalled();
    expect(del).toHaveBeenCalledWith(expect.stringMatching(/^sources:sheets:/));
  });

  it('keeps the saved source and its sheets when Redis loses the catalog write response', async () => {
    evaluate.mockImplementationOnce(async (_script, _keys, [, , entry]) => {
      list.push(JSON.parse(entry));
      throw new Error('Catalog response lost after saving');
    });

    const response = await POST(upload({ filename: 'courses.csv', csv, response: 'changes' }));

    expect(response.status).toBe(200);
    const source = await response.json();
    expect(source).toMatchObject({ id: expect.any(String), filename: 'courses.csv', rowCount: 1 });
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(source.id);
    expect(set).toHaveBeenCalledExactlyOnceWith(`sources:sheets:${source.id}`, [
      { name: '', headers: ['Program', 'Length'], rows: [['Design', '3 years']], starterQuestions: ['How long is Design?'] },
    ]);
    expect(evaluate).toHaveBeenCalledOnce();
    expect(del).not.toHaveBeenCalled();
  });

  it('parses raw spreadsheets by default and never signals fallback after catalog storage starts', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    const provider = llamaResult(tableResult);
    vi.stubGlobal('fetch', provider);
    set.mockRejectedValueOnce(new Error('catalog storage unavailable'));

    const response = await POST(upload(spreadsheet));

    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty('spreadsheetFallback');
    expect(provider).toHaveBeenCalledWith(expect.stringMatching(/expand=items/), expect.anything());
    expect(set).toHaveBeenCalledOnce();
    expect(list).toHaveLength(0);
  });

  it.each([[401, 503], [402, 429], [429, 429]])('offers the standard importer without saving when LlamaParse returns %i', async (providerStatus, status) => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: providerStatus })));
    const response = await POST(upload(spreadsheet));

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ spreadsheetFallback: true });
    expect(set).not.toHaveBeenCalled();

    expect((await POST(makeReq(csv, spreadsheet.filename))).status).toBe(200);
    expect(list).toHaveLength(1);
    expect(set).toHaveBeenCalledOnce();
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

  it('stores catalog PDFs with page labels and reserves the shared PDF allowance', async () => {
    vi.stubEnv('LLAMA_CLOUD_API_KEY', 'test-only');
    vi.stubGlobal('fetch', llamaResult({ markdown: { pages: [{ page_number: 1, success: true, markdown: 'Apply by 15 October.' }] } }));
    const document = await PDFDocument.create();
    document.addPage();
    const body = { filename: 'admissions.pdf', file: Buffer.from(await document.save()).toString('base64') };

    const response = await postPdf(upload(body, '/api/sources/pdf'));

    expect(response.status).toBe(201);
    const source = await response.json();
    expect(source).toMatchObject({ filename: body.filename, pageCount: 1, chunkCount: 0, parsed: true });
    expect(evaluate).toHaveBeenCalledWith(expect.any(String), [expect.stringMatching(/^pdf:\{workspace-import\}:month:/)], [1, 3000]);
    expect(set).toHaveBeenCalledWith(`sources:sheets:${source.id}`, [{
      name: 'Page 1', headers: ['Content'], rows: [['Apply by 15 October.']],
      starterQuestions: ['What does admissions say about application deadlines?'],
    }]);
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
  });
});
