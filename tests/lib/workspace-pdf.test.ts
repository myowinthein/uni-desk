import { PDFDocument } from 'pdf-lib';
import { afterEach, expect, it, vi } from 'vitest';
import { parseWorkspacePdf, readWorkspacePdf } from '@/lib/workspace/pdf';

afterEach(() => vi.unstubAllGlobals());

it('rejects a PDF over the page limit before sending it to the parser', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const document = await PDFDocument.create();
  for (let page = 0; page < 11; page++) document.addPage();

  await expect(readWorkspacePdf(Buffer.from(await document.save()).toString('base64')))
    .rejects.toMatchObject({ status: 400, message: expect.stringContaining('1–10 pages') });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps text on its original page even when the parser returns out-of-order results', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, markdown: { pages: [
      { page_number: 2, success: true, markdown: 'Scholarships close 30 April 2027.' },
      { page_number: 1, success: true, markdown: '| Annual tuition | GBP 18,500 |' },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  const sources = await parseWorkspacePdf('test-token', Uint8Array.of(1), 2);

  expect(sources).toEqual([
    { name: 'Page 1', headers: ['Content'], rows: [['| Annual tuition | GBP 18,500 |']] },
    { name: 'Page 2', headers: ['Content'], rows: [['Scholarships close 30 April 2027.']] },
  ]);
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v2\/parse\/job$/), expect.objectContaining({ method: 'DELETE' }));
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/files\/file$/), expect.objectContaining({ method: 'DELETE' }));
});

it('rejects partial imports and removes the temporary provider artifacts', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, markdown: { pages: [
      { page_number: 1, success: true, markdown: 'Annual tuition' },
      { page_number: 2, success: false },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(parseWorkspacePdf('test-token', Uint8Array.of(1), 2)).rejects.toMatchObject({ status: 422 });
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/v2\/parse\/job$/), expect.objectContaining({ method: 'DELETE' }));
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/files\/file$/), expect.objectContaining({ method: 'DELETE' }));
});

it('recovers from a temporary status error on the same parse job', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockRejectedValueOnce(new Error('Connection reset'))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'COMPLETED' }, markdown: { pages: [
      { page_number: 1, success: true, markdown: 'Application deadline' },
    ] } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(parseWorkspacePdf('test-token', Uint8Array.of(1), 1)).resolves.toEqual([
    { name: 'Page 1', headers: ['Content'], rows: [['Application deadline']] },
  ]);
  const requests = fetch.mock.calls.map(([url, init]) => ({ path: new URL(url).pathname, method: init.method ?? 'GET' }));
  expect(requests.filter(({ method }) => method === 'POST').map(({ path }) => path))
    .toEqual(['/api/v1/beta/files', '/api/v2/parse']);
  expect(requests.filter(({ method, path }) => method === 'GET' && path === '/api/v2/parse/job')).toHaveLength(3);
});

it('does not replay an unconfirmed create and cleans up the uploaded file', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockRejectedValueOnce(new Error('Connection reset'))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(parseWorkspacePdf('test-token', Uint8Array.of(1), 1)).rejects.toMatchObject({ status: 503 });
  expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(['POST', 'POST', 'DELETE']);
});

it('respects a provider wait beyond the deadline and retries cleanup after cancellation', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '50' } }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(parseWorkspacePdf('test-token', Uint8Array.of(1), 1))
    .rejects.toMatchObject({ status: 429, message: 'File processing is busy. Try again in 50 seconds.' });
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('?expand=markdown'))).toHaveLength(1);
  expect(fetch.mock.calls[3][0]).toMatch(/\/parse\/job\/cancel$/);
  expect(fetch.mock.calls.filter(([url, init]) => url.endsWith('/parse/job') && init.method === 'DELETE')).toHaveLength(2);
});

it('reports a terminal failed job as unreadable without exposing provider details', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ id: 'file' }))
    .mockResolvedValueOnce(Response.json({ id: 'job' }))
    .mockResolvedValueOnce(Response.json({ job: { status: 'FAILED', error_message: 'Private provider diagnostics' } }))
    .mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);

  await expect(parseWorkspacePdf('test-token', Uint8Array.of(1), 1))
    .rejects.toMatchObject({ status: 422, message: 'Couldn’t read this PDF. Try another copy.' });
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(false);
});
