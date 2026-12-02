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
