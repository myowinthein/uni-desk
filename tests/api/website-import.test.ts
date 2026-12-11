import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebsiteDraft } from '@/lib/website-import-state';
import type { SourceEntry } from '@/lib/types';
import type { WorkspaceSheet, WorkspaceSource } from '@/lib/workspace/contracts';
import type { WorkspaceQuery } from '@/lib/workspace/db';
import { mockAdminAuthModule } from '@/tests/helpers/mock-admin-auth';

const { drafts, catalog, workspaceCatalog, reservation, release, store, workspaceStore, updateCatalogDate, updateWorkspaceDate, addCatalogAliases, addWorkspaceAliases, fetchProvider, activeWorkspace } = vi.hoisted(() => ({
  drafts: new Map<string, WebsiteDraft>(),
  catalog: [] as SourceEntry[],
  workspaceCatalog: new Map<string, WorkspaceSource[]>(),
  reservation: vi.fn(),
  release: vi.fn(),
  store: vi.fn(),
  workspaceStore: vi.fn(),
  updateCatalogDate: vi.fn(),
  updateWorkspaceDate: vi.fn(),
  addCatalogAliases: vi.fn(),
  addWorkspaceAliases: vi.fn(),
  fetchProvider: vi.fn<typeof fetch>(),
  activeWorkspace: vi.fn(),
}));
const { workspaceQuery, startVectorJobs } = vi.hoisted(() => ({ workspaceQuery: vi.fn(), startVectorJobs: vi.fn() }));

vi.mock('@/lib/admin-auth', () => mockAdminAuthModule());
vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: activeWorkspace }));
vi.mock('@/lib/workspace/db', () => ({ workspaceTransaction: (run: (client: unknown) => unknown) => run({ query: workspaceQuery }) }));
vi.mock('@/lib/workspace/vector-jobs', () => ({ startWorkspaceVectorJobs: startVectorJobs }));
vi.mock('@/lib/workspace/source-upload', () => ({ lockActiveWorkspace: () => ({ maxExpiresAt: new Date(Date.now() + 60_000) }) }));
vi.mock('@/lib/workspace/sources', () => ({
  listWorkspaceWebsiteSources: (id: string) => workspaceCatalog.get(id) ?? [],
  saveWorkspaceWebsite: workspaceStore,
  updateWorkspaceWebsiteDate: updateWorkspaceDate,
  addWorkspaceWebsiteAliases: addWorkspaceAliases,
  retireWorkspaceWebsiteVectors: async () => {},
  indexWorkspaceSource: async () => {},
}));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: async () => {}, workspaceEventOrigin: () => undefined }));
vi.mock('@/lib/source-catalog', () => ({ listPlatformSources: async () => catalog.slice() }));
vi.mock('@/lib/source-catalog-admin', () => ({ savePlatformWebsite: store, updatePlatformWebsiteDate: updateCatalogDate, addPlatformWebsiteAliases: addCatalogAliases }));
vi.mock('@/lib/website-import-state', () => ({
  readWebsiteDraft: async (scope: { ownerId: string } | null) => drafts.get(scope?.ownerId ?? 'admin') ?? null,
  saveWebsiteDraft: async (scope: { ownerId: string } | null, draft: WebsiteDraft) => {
    drafts.set(scope?.ownerId ?? 'admin', structuredClone(draft));
  },
  discardWebsiteDraft: async (scope: { ownerId: string } | null) => { drafts.delete(scope?.ownerId ?? 'admin'); },
  withWebsiteImportLock: async (_scope: unknown, _token: string, run: () => unknown) => run(),
  reserveWebsiteImport: reservation,
  websiteAllowance: async (scope: { ownerId: string } | null) => ({ site: 1000, ...(scope ? { workspace: 13 } : {}) }),
}));

import { verifyAdminToken } from '@/lib/admin-auth';
import { POST, GET } from '@/app/api/sources/website/route';
import { POST as workspacePost, GET as workspaceGet } from '@/app/api/workspace/sources/website/route';
import { WorkspaceError } from '@/lib/workspace/error';
import { websiteDigest } from '@/lib/firecrawl';

const url = 'https://www.ox.ac.uk/admissions/undergraduate';
const funding = `${url}/fees-and-funding`;
const outside = 'https://www.ox.ac.uk/news';
const workspaceUrl = '/api/workspace/sources/website';
function request(body?: object, path = '/api/sources/website') {
  return new NextRequest(`https://uni.test${path}`, body ? {
    method: 'POST', headers: { host: 'uni.test', origin: 'https://uni.test' }, body: JSON.stringify(body),
  } : {});
}

function page(address = url, statusCode = 200, text = '# Undergraduate admissions\nApply by 15 October.') {
  return { markdown: text, metadata: { url: address, sourceURL: address, statusCode, contentType: 'text/html', title: 'Oxford admissions' } };
}
function provider(data: object) { fetchProvider.mockResolvedValueOnce(Response.json({ success: true, ...data })); }
function providerError(status: number, data: object = {}, headers?: HeadersInit) {
  fetchProvider.mockResolvedValueOnce(Response.json({ success: false, error: 'Provider detail containing a private URL', ...data }, { status, headers }));
}

function savedWebsite() {
  const fetchedAt = '2026-12-01T10:00:00.000Z';
  const title = page().metadata.title;
  return { url, fetchedAt, title, digest: websiteDigest({ url, title, fetchedAt, markdown: page().markdown }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  drafts.clear();
  catalog.length = 0;
  workspaceCatalog.clear();
  vi.stubGlobal('fetch', fetchProvider);
  vi.stubEnv('FIRECRAWL_API_KEY', 'test-only');
  vi.mocked(verifyAdminToken).mockResolvedValue(true);
  workspaceQuery.mockResolvedValue({ rows: [] });
  startVectorJobs.mockResolvedValue(undefined);
  release.mockResolvedValue(0);
  reservation.mockResolvedValue(release);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('website sources', () => {
  it('rejects unauthenticated imports and unsuitable URLs before reserving credits', async () => {
    vi.mocked(verifyAdminToken).mockResolvedValueOnce(false);
    expect((await POST(request({ action: 'start', mode: 'scrape', url }))).status).toBe(401);
    for (const target of ['https://localhost/', 'https://server.internal/', 'https://127.0.0.1/', 'https://[::1]/', `${url}?query=1`, 'http://www.ox.ac.uk/']) {
      expect((await POST(request({ action: 'start', mode: 'scrape', url: target }))).status).toBe(400);
    }
    expect(reservation).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
  });

  it('rejects multiple addresses in one batch entry before charging credits', async () => {
    for (const combined of [`${url}, ${funding}`, `${url} ${funding}`, `${url}\n${funding}`]) {
      const response = await POST(request({ action: 'start', mode: 'batch', urls: [outside, combined] }));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('URL 2') });
    }
    expect(reservation).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
  });

  it('previews user-selected domains in both views, including .com and other country domains', async () => {
    activeWorkspace.mockResolvedValue({ id: 'workspace-a', email: '', expiresAt: new Date(Date.now() + 60_000) });
    const school = 'https://www.bradfordgrammar.com/admissions/';
    const university = 'https://www.u-tokyo.ac.jp/en/';
    provider({ data: page(school) });
    provider({ data: page(university) });
    const admin = await POST(request({ action: 'start', mode: 'scrape', url: school }));
    const workspace = await workspacePost(request({ action: 'start', mode: 'scrape', url: university }, workspaceUrl));
    expect(await admin.json()).toMatchObject({ draft: { pages: [expect.objectContaining({ url: school })] } });
    expect(await workspace.json()).toMatchObject({ draft: { pages: [expect.objectContaining({ url: university })] } });
    expect(store).not.toHaveBeenCalled();
  });

  it('rejects a scrape result that redirects to a different site', async () => {
    const result = page();
    result.metadata.url = 'https://www.ed.gov/';
    provider({ data: result });
    expect((await POST(request({ action: 'start', mode: 'scrape', url }))).status).toBe(422);
    expect(drafts.size).toBe(0);
  });

  it('offers saved pages for refresh and rejects their re-import before reserving credits', async () => {
    const website = savedWebsite();
    catalog.push({ id: 'catalog-page', filename: website.title, website, rowCount: 1, chunkCount: 1, uploadedAt: website.fetchedAt });
    const ownerId = 'workspace-a';
    activeWorkspace.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date(Date.now() + 60_000) });
    workspaceCatalog.set(ownerId, [{ id: 'shared-page', filename: website.title, website, rowCount: 1, createdAt: website.fetchedAt, inherited: true, institutions: [] }]);

    expect(await (await GET(request())).json()).toMatchObject({ savedUrls: [url], refreshableWebsiteIds: { [url]: 'catalog-page' } });
    expect(await (await workspaceGet(request(undefined, workspaceUrl))).json()).toMatchObject({ savedUrls: [url], refreshableWebsiteIds: {} });
    for (const [post, path] of [[POST, '/api/sources/website'], [workspacePost, workspaceUrl]] as const) {
      const response = await post(request({ action: 'start', mode: 'scrape', url: `${url}#how-to-apply` }, path));
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ issue: 'already-saved', error: 'This page is already saved.' });
    }
    expect(reservation).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
    expect(drafts.size).toBe(0);
  });

  it('skips saved URLs in batch imports and only charges for new pages', async () => {
    const website = savedWebsite();
    catalog.push({ id: 'source', filename: website.title, website, rowCount: 1, chunkCount: 1, uploadedAt: website.fetchedAt });

    const duplicate = await POST(request({ action: 'start', mode: 'batch', urls: [url, `${url}#details`] }));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ issue: 'already-saved' });
    expect(reservation).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();

    provider({ id: 'new-pages' });
    const response = await POST(request({ action: 'start', mode: 'batch', urls: [url, funding, `${funding}#fees`] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ draft: { status: 'running', total: 1 } });
    expect(reservation).toHaveBeenCalledExactlyOnceWith(null, 1);
    expect(JSON.parse(String(fetchProvider.mock.calls[0][1]?.body))).toMatchObject({ urls: [funding] });
  });

  it('saves a confirmed redirect alias and skips it when a later batch includes new pages', async () => {
    const original = 'https://www.manchester.ac.uk/collaborate';
    const canonical = `${original}/index.htm`;
    const research = 'https://www.manchester.ac.uk/research/';
    const redirected = page(original);
    redirected.metadata.url = canonical;
    store.mockImplementation(async (filename: string, _sheets: WorkspaceSheet[], website: SourceEntry['website']) => {
      catalog.push({ id: 'catalog-page', filename, website, rowCount: 1, chunkCount: 1, uploadedAt: '2026-12-09' });
    });
    provider({ data: redirected });
    const initial = await (await POST(request({ action: 'start', mode: 'scrape', url: original }))).json();
    const saved = await POST(request({ action: 'save', id: initial.draft.id, urls: [canonical] }));
    expect(await saved.json()).toMatchObject({
      savedUrls: [canonical, original], refreshableWebsiteIds: { [original]: 'catalog-page' },
      savedSources: [{ website: { url: canonical, aliases: [original] } }],
    });

    provider({ id: 'research-only' });
    const batch = await (await POST(request({ action: 'start', mode: 'batch', urls: [research], skippedUrls: [original] }))).json();
    expect(batch.draft).toMatchObject({ total: 1, skippedUrls: [original] });
    expect(JSON.parse(String(fetchProvider.mock.calls[1][1]?.body))).toMatchObject({ urls: [research] });
    provider({ status: 'completed', completed: 1, total: 1, data: [page(research)] });
    const review = await (await POST(request({ action: 'poll', id: batch.draft.id }))).json();
    expect(review.draft).toMatchObject({ pages: [{ url: research }], skippedUrls: [original], failed: 0 });
    expect(reservation.mock.calls).toEqual([[null, 1], [null, 1]]);
  });

  it.each(['catalog', 'workspace'] as const)('learns a redirect to a previously saved %s page after one fetch', async (scope) => {
    const ownerId = 'workspace-a';
    const original = 'https://www.manchester.ac.uk/collaborate/';
    const website = { ...savedWebsite(), url: `${original}index.htm` };
    const inherited = scope === 'workspace';
    const entry: SourceEntry & WorkspaceSource = { id: 'previous-page', filename: 'Collaborate', website, rowCount: 1, chunkCount: 1,
      uploadedAt: website.fetchedAt, createdAt: website.fetchedAt, inherited, institutions: [] };
    const post = scope === 'catalog' ? POST : workspacePost;
    const get = scope === 'catalog' ? GET : workspaceGet;
    const path = scope === 'catalog' ? '/api/sources/website' : workspaceUrl;
    const addAliases = scope === 'catalog' ? addCatalogAliases : addWorkspaceAliases;
    activeWorkspace.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date(Date.now() + 60_000) });
    if (scope === 'catalog') catalog.push(entry);
    else workspaceCatalog.set(ownerId, [entry]);
    addAliases.mockImplementationOnce(async (...args) => { entry.website = { ...website, aliases: args.at(-1) }; });
    const redirected = page(original);
    redirected.metadata.url = website.url;
    provider({ data: redirected });

    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await post(request({ action: 'start', mode: 'scrape', url: original }, path));
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ issue: 'already-saved' });
    }
    const state = await (await get(request(undefined, path))).json();
    expect(state.savedUrls).toEqual([website.url, original]);
    expect(state.refreshableWebsiteIds[original]).toBe(inherited ? undefined : entry.id);
    expect(addAliases).toHaveBeenCalledTimes(1);
    expect(fetchProvider).toHaveBeenCalledTimes(1);
    expect(reservation).toHaveBeenCalledTimes(1);
    expect(store).not.toHaveBeenCalled();
    expect(workspaceStore).not.toHaveBeenCalled();
  });

  it('keeps an unreturned new URL visible as failed when a different batch URL resolves to a saved page', async () => {
    const saved = savedWebsite();
    catalog.push({ id: 'catalog-page', filename: saved.title, website: saved, rowCount: 1, chunkCount: 1, uploadedAt: saved.fetchedAt });
    provider({ id: 'batch-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', urls: [funding, outside] }))).json();
    const redirected = page(funding);
    redirected.metadata.url = url;
    provider({ status: 'completed', completed: 1, total: 2, data: [redirected] });
    provider({});

    const review = await (await POST(request({ action: 'poll', id: draft.id }))).json();
    expect(review.draft).toMatchObject({ pages: [{ url, aliases: [funding] }], failed: 1, failedUrls: [outside] });
    expect(addCatalogAliases).toHaveBeenCalledWith('catalog-page', url, [funding]);
  });

  it('saves reviewed text and binds the citation to the submitted source URL, not an output link', async () => {
    store.mockImplementation(async (filename: string, _sheets: WorkspaceSheet[], website: SourceEntry['website']) => {
      catalog.push({ id: 'catalog-page', filename, website, rowCount: 1, chunkCount: 1, uploadedAt: '2026-12-09' });
    });
    provider({ data: page(url, 200, '# Admissions\n[Apply](https://other.example) by 15 October.') });
    const { draft } = await (await POST(request({ action: 'start', mode: 'scrape', url }))).json();
    expect(draft.pages[0].url).toBe(url);
    expect(store).not.toHaveBeenCalled();
    expect((await POST(request({ action: 'save', id: draft.id, urls: [outside] }))).status).toBe(400);
    const saved = await POST(request({ action: 'save', id: draft.id, urls: [url] }));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ savedSources: [{ id: 'catalog-page', filename: 'Oxford admissions', website: { url } }] });
    expect(store).toHaveBeenCalledWith('Oxford admissions',
      [expect.objectContaining({ name: 'Admissions', website: expect.objectContaining({ url }) })],
      expect.objectContaining({ url }), undefined);
  });

  it('returns a new website source without assigning an institution from the old form', async () => {
    const ownerId = 'workspace-a';
    activeWorkspace.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date(Date.now() + 60_000) });
    workspaceStore.mockImplementation(async (_client: unknown, workspaceId: string, filename: string, sheets: WorkspaceSheet[]) => {
      const source = { id: 'workspace-page', filename, website: sheets[0].website, institutions: [],
        rowCount: 1, createdAt: '2026-12-09', inherited: false };
      workspaceCatalog.set(workspaceId, [source]);
      return { source, rows: [], retired: [] };
    });
    provider({ data: page() });
    const start = await workspacePost(request({ action: 'start', mode: 'scrape', url, institution: 'University of Oxford' }, workspaceUrl));
    const { draft } = await start.json();
    const saved = await workspacePost(request({ action: 'save', id: draft.id, urls: [url] }, workspaceUrl));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      draft: { status: 'saved' }, slots: 4,
      savedSources: [{ id: 'workspace-page', filename: 'Oxford admissions', rowCount: 1, institutions: [], website: { url } }],
    });
    const sheets = workspaceStore.mock.calls[0][3] as WorkspaceSheet[];
    expect(sheets[0]).toMatchObject({ headers: ['Content'], rows: [[page().markdown]] });
    expect(sheets[0].website).not.toHaveProperty('institution');
  });

  it('discovers pages on the starting site and opens a resumable batch that keeps valid results when a URL fails', async () => {
    const longTitle = 'Undergraduate fees and funding: information for prospective students on tuition, scholarships, living costs, financial support and preparing a budget for your studies';
    provider({ links: [{ url }, { url: funding, title: longTitle }, { url: 'https://www.ed.gov/' }] });
    const mapped = await (await POST(request({ action: 'start', mode: 'map', url, topic: 'scholarships' }))).json();
    expect(mapped.draft.links).toEqual([{ url, title: new URL(url).pathname }, { url: funding, title: longTitle }]);
    expect(JSON.parse(String(fetchProvider.mock.calls[0][1]?.body))).toEqual({ url, limit: 30 });
    provider({ id: 'batch-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', id: mapped.draft.id, urls: [url, funding] }))).json();
    expect(reservation.mock.calls).toEqual([[null, 1], [null, 2]]);
    expect(draft).toMatchObject({ status: 'running', total: 2 });
    expect((await (await GET(request())).json()).draft).toMatchObject({ id: draft.id, status: 'running', total: 2 });
    provider({ status: 'queued' });
    const queued = await (await POST(request({ action: 'poll', id: draft.id, response: 'progress' }))).json();
    expect(queued.draft).toMatchObject({ status: 'running', completed: 0, total: 2 });
    provider({ status: 'completed', completed: 1, total: 2, data: [page(), page(funding, 404)] });
    const reviewed = await (await POST(request({ action: 'poll', id: draft.id, response: 'progress' }))).json();
    expect(Object.keys(reviewed)).toEqual(['draft']);
    expect(reviewed.draft).toMatchObject({ status: 'review', failed: 1, pages: [expect.objectContaining({ url })] });
    expect((await POST(request({ action: 'save', id: draft.id, urls: [url] }))).status).toBe(200);
    expect(store).toHaveBeenCalledOnce();
  });

  it('uses the stored discovery list and only charges for new pages when extending a preview', async () => {
    const redirected = `${url}/overview`;
    const links = [url, redirected, funding].map(url => ({ url, title: url }));
    provider({ links });
    const mapped = await (await POST(request({ action: 'start', mode: 'map', url }))).json();
    provider({ id: 'first-batch' });
    const first = await (await POST(request({ action: 'start', mode: 'batch', id: mapped.draft.id, urls: [url] }))).json();
    const original = page();
    original.metadata.url = redirected;
    provider({ status: 'completed', completed: 1, total: 1, data: [original] });
    await POST(request({ action: 'poll', id: first.draft.id }));

    const { draft } = await (await GET(request())).json();
    expect(draft).toMatchObject({ status: 'review', links, fetchedUrls: [url], pages: [expect.objectContaining({ url: redirected })] });
    expect(reservation.mock.calls).toEqual([[null, 1], [null, 1]]);
    const extend = (urls: string[]) => POST(request({ action: 'start', mode: 'batch', id: draft.id, urls }));
    expect((await extend([outside])).status).toBe(400);
    expect((await extend([url, redirected])).status).toBe(400);
    expect(fetchProvider).toHaveBeenCalledTimes(3);

    provider({ id: 'second-batch' });
    const second = await (await extend([url, redirected, funding])).json();
    expect(JSON.parse(String(fetchProvider.mock.calls[3][1]?.body))).toMatchObject({ urls: [funding] });
    expect(reservation.mock.calls).toEqual([[null, 1], [null, 1], [null, 1]]);
    expect(second.draft).toMatchObject({ status: 'running', total: 1, pages: draft.pages });
    provider({ status: 'completed', completed: 1, total: 1, data: [page(funding)] });
    const result = await (await POST(request({ action: 'poll', id: second.draft.id }))).json();
    expect(result.draft).toMatchObject({ status: 'review', links, fetchedUrls: [url, funding], failed: 0 });
    expect(result.draft.pages.map((page: { url: string }) => page.url)).toEqual([redirected, funding]);
    expect((await POST(request({ action: 'save', id: second.draft.id, urls: [redirected, funding] }))).status).toBe(200);
    expect(store.mock.calls.map(call => call[2].url)).toEqual([redirected, funding]);
  });

  it('caps crawl requests and filters pages outside the chosen section', async () => {
    expect((await POST(request({ action: 'start', mode: 'crawl', url, limit: 21 }))).status).toBe(400);
    expect(reservation).not.toHaveBeenCalled();
    provider({ id: 'crawl-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'crawl', url, limit: 2 }))).json();
    expect(reservation).toHaveBeenCalledWith(null, 2);
    const body = JSON.parse(String(fetchProvider.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ limit: 2, includePaths: ['^/admissions/undergraduate(?:/|$)'], allowExternalLinks: false });
    provider({ status: 'completed', completed: 2, total: 2, data: [page(), page(outside)] });
    provider({ errors: [] });
    const reviewed = await (await POST(request({ action: 'poll', id: draft.id }))).json();
    expect(reviewed.draft).toMatchObject({ status: 'review', failed: 1, pages: [expect.objectContaining({ url })] });
  });

  it('keeps a saved source on failed refresh and rejects a stale replacement', async () => {
    const entry = { id: 'source', filename: 'Old admissions', website: { url, fetchedAt: '2026-12-01', digest: 'old' } } as SourceEntry;
    catalog.push(entry);
    provider({ data: page(url, 404) });
    expect((await POST(request({ action: 'start', sourceId: entry.id }))).status).toBe(422);
    expect(store).not.toHaveBeenCalled();
    expect(catalog[0]).toBe(entry);

    provider({ data: page() });
    const { draft } = await (await POST(request({ action: 'start', sourceId: entry.id }))).json();
    expect(draft.pages[0].changed).toBe(true);
    entry.website = { ...entry.website!, fetchedAt: '2026-12-02' };
    expect((await POST(request({ action: 'save', id: draft.id, urls: [url] }))).status).toBe(409);
    expect(store).not.toHaveBeenCalled();
  });

  it('automatically records an unchanged catalog check without replacing the source', async () => {
    const website = savedWebsite();
    const entry = { id: 'source', filename: website.title, website, rowCount: 2, chunkCount: 2, uploadedAt: website.fetchedAt };
    catalog.push(entry);
    updateCatalogDate.mockImplementationOnce(async (_id, _previousDate, fetchedAt) => {
      catalog[0] = { ...entry, website: { ...website, fetchedAt } };
    });
    provider({ data: page() });

    const response = await POST(request({ action: 'start', sourceId: entry.id }));
    expect(response.status).toBe(200);
    const { draft, savedSources } = await response.json();
    expect(draft).toMatchObject({ status: 'saved', pages: [], checkedAt: expect.any(String) });
    expect(savedSources).toEqual([{ ...entry, website: { ...website, fetchedAt: draft.checkedAt } }]);
    expect(updateCatalogDate).toHaveBeenCalledWith(entry.id, website.fetchedAt, draft.checkedAt);
    expect(store).not.toHaveBeenCalled();
    expect(reservation).toHaveBeenCalledExactlyOnceWith(null, 1);
    expect((await (await GET(request())).json()).draft.checkedAt).toBe(draft.checkedAt);
  });

  it('returns the updated workspace row after an unchanged check', async () => {
    const ownerId = 'workspace-a';
    const website = savedWebsite();
    const source = { id: 'source', filename: website.title, website, rowCount: 2, createdAt: website.fetchedAt, inherited: false, institutions: [] };
    workspaceCatalog.set(ownerId, [source]);
    activeWorkspace.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date(Date.now() + 60_000) });
    updateWorkspaceDate.mockImplementationOnce(async (_client, _ownerId, _id, _previousDate, fetchedAt) => ({ ...source, website: { ...website, fetchedAt } }));
    provider({ data: page() });

    const response = await workspacePost(request({ action: 'start', sourceId: source.id }, workspaceUrl));
    expect(response.status).toBe(200);
    const { draft, savedSources } = await response.json();
    expect(draft).toMatchObject({ status: 'saved', pages: [], checkedAt: expect.any(String) });
    expect(savedSources).toEqual([{ ...source, website: { ...website, fetchedAt: draft.checkedAt } }]);
    expect(updateWorkspaceDate).toHaveBeenCalledWith(expect.anything(), ownerId, source.id, website.fetchedAt, draft.checkedAt);
    expect(workspaceStore).not.toHaveBeenCalled();
    expect(fetchProvider).toHaveBeenCalledTimes(1);
  });

  it('replaces a changed website only when saved and records work for the old and new rows once', async () => {
    const ownerId = 'workspace-a';
    const oldRow = 'old-row';
    const website = { ...savedWebsite(), institution: 'University of Oxford' };
    const source = { id: 'source', filename: website.title, website, rowCount: 1, createdAt: website.fetchedAt, inherited: false, institutions: [website.institution] };
    workspaceCatalog.set(ownerId, [source]);
    activeWorkspace.mockResolvedValue({ id: ownerId, email: '', expiresAt: new Date(Date.now() + 60_000) });
    workspaceQuery.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT 1 FROM workspace_profile')) return { rowCount: 1 };
      if (sql.startsWith('SELECT id, created_at')) return { rows: [source] };
      if (sql.startsWith('DELETE FROM workspace_source_row')) return { rows: [{ id: oldRow }] };
      if (sql.includes('has_table_privilege')) return { rows: [{ available: true }] };
      return { rows: [] };
    });
    const { saveWorkspaceWebsite } = await vi.importActual<typeof import('@/lib/workspace/sources')>('@/lib/workspace/sources');
    workspaceStore.mockImplementationOnce(async (client: WorkspaceQuery, owner: string, filename: string, sheets: WorkspaceSheet[], refresh) => {
      const saved = await saveWorkspaceWebsite(client, owner, filename, sheets, refresh);
      workspaceCatalog.set(owner, [saved.source]);
      return saved;
    });
    provider({ data: page(url, 200, '# Undergraduate admissions\nApply by 30 October.') });

    const preview = await workspacePost(request({ action: 'start', sourceId: source.id }, workspaceUrl));
    expect(preview.status).toBe(200);
    const { draft } = await preview.json();
    expect(draft).toMatchObject({ status: 'review', pages: [expect.objectContaining({ changed: true })] });
    expect(workspaceCatalog.get(ownerId)).toEqual([source]);
    expect(workspaceStore).not.toHaveBeenCalled();
    expect(startVectorJobs).not.toHaveBeenCalled();

    const save = () => workspacePost(request({ action: 'save', id: draft.id, urls: [url] }, workspaceUrl));
    const response = await save();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ draft: { status: 'saved' }, savedSources: [{
      id: source.id, createdAt: source.createdAt, institutions: [website.institution], website: { institution: website.institution },
    }] });
    expect(workspaceCatalog.get(ownerId)?.[0].website?.digest).not.toBe(website.digest);
    expect(workspaceQuery).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM workspace_source_row WHERE workspace_id'), [ownerId, source.id]);
    const [rowOwner, sourceId, inserted] = workspaceQuery.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO workspace_source_row'))![1];
    expect([rowOwner, sourceId]).toEqual([ownerId, source.id]);
    const rows = JSON.parse(inserted);
    expect(rows).toEqual([expect.objectContaining({
      id: expect.any(String), excerpt: expect.stringContaining('Apply by 30 October.'), institution: website.institution,
    })]);
    const [jobOwner, recorded] = workspaceQuery.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO workspace_vector_job'))![1];
    expect(jobOwner).toBe(ownerId);
    const jobs = JSON.parse(recorded);
    expect(jobs).toEqual([
      { id: expect.any(String), kind: 'retire', sourceId: source.id, rowIds: [oldRow] },
      { id: expect.any(String), kind: 'index', sourceId: source.id, rowIds: [rows[0].id] },
    ]);
    expect(startVectorJobs).toHaveBeenCalledExactlyOnceWith(jobs.map((job: { id: string }) => job.id));

    expect((await save()).status).toBe(200);
    expect(workspaceStore).toHaveBeenCalledOnce();
    expect(workspaceQuery.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO workspace_vector_job'))).toHaveLength(1);
  });

  it('can finish a pending unchanged check without another fetch', async () => {
    const website = savedWebsite();
    const entry = { id: 'source', filename: website.title, website, rowCount: 2, chunkCount: 2, uploadedAt: website.fetchedAt };
    catalog.push(entry);
    const checkedAt = '2026-12-02T10:00:00.000Z';
    drafts.set('admin', { id: 'pending-check', status: 'review', failed: 0, links: [], refresh: { id: entry.id, fetchedAt: website.fetchedAt },
      pages: [{ url, title: website.title, markdown: page().markdown, fetchedAt: checkedAt, changed: false }] });
    updateCatalogDate.mockImplementationOnce(async () => { catalog[0] = { ...entry, website: { ...website, fetchedAt: checkedAt } }; });

    const response = await POST(request({ action: 'save', id: 'pending-check', urls: [url] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ draft: { status: 'saved', checkedAt }, savedSources: [{ id: entry.id, website: { fetchedAt: checkedAt } }] });
    expect(reservation).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
  });

  it('applies the workspace cap before calling Firecrawl and keeps a draft private to its workspace', async () => {
    const session = (id: string) => ({ id, email: '', expiresAt: new Date(Date.now() + 60_000) });
    activeWorkspace.mockResolvedValue(session('workspace-a'));
    const initial = await (await workspaceGet(request(undefined, workspaceUrl))).json();
    expect(initial.allowance).toEqual({ site: 1000, workspace: 13 });
    expect((await workspacePost(request({ action: 'start', mode: 'crawl', url, limit: 6 }, workspaceUrl))).status).toBe(400);
    reservation.mockRejectedValueOnce(new WorkspaceError('This workspace doesn’t have enough website import credits left.', 429));
    expect((await workspacePost(request({ action: 'start', mode: 'scrape', url }, workspaceUrl))).status).toBe(429);
    expect(fetchProvider).not.toHaveBeenCalled();
    provider({ data: page() });
    await workspacePost(request({ action: 'start', mode: 'scrape', url }, workspaceUrl));
    expect((await (await workspaceGet(request(undefined, workspaceUrl))).json()).draft.pages).toHaveLength(1);
    activeWorkspace.mockResolvedValue(session('workspace-b'));
    expect((await (await workspaceGet(request(undefined, workspaceUrl))).json()).draft).toBe(null);
  });

  it('returns retry timing and restores the allowance on a rejected request in both views', async () => {
    activeWorkspace.mockResolvedValue({ id: 'workspace-a', email: '', expiresAt: new Date(Date.now() + 60_000) });
    for (const [post, path] of [[POST, '/api/sources/website'], [workspacePost, workspaceUrl]] as const) {
      providerError(429, {}, { 'Retry-After': '12' });
      const response = await post(request({ action: 'start', mode: 'scrape', url }, path));
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({ error: 'Website imports are busy.', issue: 'busy', retryAfter: 12 });
    }
    expect(release).toHaveBeenCalledTimes(2);
    expect(drafts.size).toBe(0);
  });

  it.each([
    { providerStatus: 402, details: {}, status: 429, issue: 'credits', refunded: true },
    { providerStatus: 401, details: {}, status: 503, issue: 'unavailable', refunded: false },
    { providerStatus: 400, details: {}, status: 503, issue: 'unavailable', refunded: false },
    { providerStatus: 403, details: { code: 'UNSUPPORTED_SITE' }, status: 422, issue: 'page', refunded: false },
    { providerStatus: 408, details: { code: 'SCRAPE_TIMEOUT' }, status: 503, issue: 'temporary', refunded: false },
    { providerStatus: 503, details: {}, status: 503, issue: 'temporary', refunded: false },
    { providerStatus: 429, details: { jobId: 'already-started' }, status: 429, issue: 'busy', refunded: false },
  ])('maps provider $providerStatus to $issue without exposing provider text', async ({ providerStatus, details, status, issue, refunded }) => {
    providerError(providerStatus, details);
    const response = await POST(request({ action: 'start', mode: 'scrape', url }));
    expect(response.status).toBe(status);
    const body = await response.json();
    expect(body.issue).toBe(issue);
    expect(body.error).not.toContain('private URL');
    expect(release).toHaveBeenCalledTimes(refunded ? 1 : 0);
  });

  it('keeps the reservation and sends a single request when the connection drops during a start', async () => {
    fetchProvider.mockRejectedValueOnce(new TypeError('Connection lost'));
    const response = await POST(request({ action: 'start', mode: 'crawl', url, limit: 2 }));
    expect(await response.json()).toMatchObject({ issue: 'temporary', error: expect.stringContaining('confirm the import started') });
    expect(fetchProvider).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
  });

  it('preserves partial results through rate limiting and job expiry and still lets staff save them', async () => {
    provider({ id: 'batch-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', urls: [url, funding] }))).json();
    const poll = () => POST(request({ action: 'poll', id: draft.id, response: 'progress' }));
    provider({ status: 'scraping', completed: 1, total: 2, data: [page()] });
    await poll();
    providerError(429, {}, { 'Retry-After': '5' });
    expect(await (await poll()).json()).toMatchObject({ issue: 'busy', retryAfter: 5 });
    expect(drafts.get('admin')).toMatchObject({ status: 'running', pages: [expect.objectContaining({ url })] });
    expect(release).not.toHaveBeenCalled();

    providerError(404);
    expect(await (await poll()).json()).toMatchObject({
      draft: { status: 'review', interrupted: 'expired', pages: [expect.objectContaining({ url })] },
    });
    expect((await POST(request({ action: 'save', id: draft.id, urls: [url] }))).status).toBe(200);
  });

  it('keeps a completed batch in progress until the saved result cursor is read', async () => {
    const job = '/v2/batch/scrape/paged-batch';
    const next = `${job}?skip=1`;
    provider({ id: 'paged-batch' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', urls: [url, funding] }))).json();
    const poll = () => POST(request({ action: 'poll', id: draft.id, response: 'progress' }));

    provider({ status: 'completed', completed: 2, total: 2, next, data: [page()] });
    expect(await (await poll()).json()).toMatchObject({
      draft: { status: 'running', pages: [expect.objectContaining({ url })] },
    });

    provider({ status: 'completed', completed: 2, total: 2, next, data: [page()] });
    provider({ data: [page(funding)] });
    expect(await (await poll()).json()).toMatchObject({
      draft: {
        status: 'review', completed: 2, failed: 0,
        pages: [expect.objectContaining({ url }), expect.objectContaining({ url: funding })],
      },
    });
    expect(fetchProvider.mock.calls.slice(1).map(([target]) => {
      const { pathname, search } = new URL(String(target));
      return pathname + search;
    })).toEqual([job, job, next]);
    expect(reservation).toHaveBeenCalledExactlyOnceWith(null, 2);
  });

  it('reports batch failures alongside usable results and distinguishes unreadable pages from request failures', async () => {
    provider({ data: page(url, 403) });
    const unreadable = await POST(request({ action: 'start', mode: 'scrape', url }));
    expect(await unreadable.json()).toMatchObject({ issue: 'page' });
    expect(release).not.toHaveBeenCalled();

    provider({ id: 'batch-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', urls: [url, funding] }))).json();
    provider({ status: 'completed', completed: 1, total: 2, data: [page()] });
    provider({ robotsBlocked: [funding] });
    const reviewed = await (await POST(request({ action: 'poll', id: draft.id, response: 'progress' }))).json();
    expect(reviewed.draft).toMatchObject({ status: 'review', failed: 1, failedUrls: [funding], pages: [expect.objectContaining({ url })] });
  });

  it('keeps batch inputs available after reopening an unsuccessful import', async () => {
    const urls = [url, `${funding}/programs,fees`];
    provider({ id: 'batch-123' });
    const { draft } = await (await POST(request({ action: 'start', mode: 'batch', urls }))).json();
    provider({ status: 'completed', completed: 2, total: 2, data: urls.map(address => page(address, 403)) });
    await POST(request({ action: 'poll', id: draft.id, response: 'progress' }));

    expect(await (await GET(request())).json()).toMatchObject({ draft: {
      status: 'review', pages: [], failedUrls: urls,
      retryInput: { mode: 'batch', urls },
    } });
    expect(reservation).toHaveBeenCalledWith(null, 2);
  });
});
