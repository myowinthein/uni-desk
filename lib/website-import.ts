import { waitUntil } from '@vercel/functions';
import { randomUUID } from 'node:crypto';
import { approvedWebsiteHosts, approvedWebsiteUrl, readWebsitePage, requestFirecrawl, requireWebsiteUrl, websiteDigest, websitePathPattern, websiteScrapeOptions, websiteSheets, withinWebsiteScope, type FirecrawlDocument } from './firecrawl';
import { listPlatformSources } from './source-catalog';
import { savePlatformWebsite } from './source-catalog-admin';
import { discardWebsiteDraft, readWebsiteDraft, reserveWebsiteImport, saveWebsiteDraft, websiteAllowance, withWebsiteImportLock, type ImportScope, type WebsiteDraft } from './website-import-state';
import { WEBSITE_LIMIT, type WebsitePage, type WebsiteReview, type WebsiteSource } from './website-source';
import { workspaceTransaction } from './workspace/db';
import { WORKSPACE_MAX_SOURCES } from './workspace/contracts';
import { publishWorkspace, workspaceEventOrigin } from './workspace/events';
import { WorkspaceError, workspaceBody, workspaceJson } from './workspace/http';
import { WORKSPACE_MAX_INSTITUTION_LENGTH } from './workspace/institutions';
import { lockActiveWorkspace } from './workspace/source-upload';
import { indexWorkspaceSource, listWorkspaceWebsiteSources, retireWorkspaceWebsiteVectors, saveWorkspaceWebsite } from './workspace/sources';
import type { NextRequest } from 'next/server';

async function sources(scope: ImportScope) {
  return scope ? listWorkspaceWebsiteSources(scope.ownerId) : listPlatformSources();
}

async function verifyWorkspace(scope: ImportScope) {
  if (!scope) return;
  const active = await workspaceTransaction(client => lockActiveWorkspace(client, scope.ownerId));
  scope.expiresAt = active.maxExpiresAt;
}

async function persistDraft(scope: ImportScope, draft: WebsiteDraft) {
  if (!scope) return saveWebsiteDraft(scope, draft);
  return workspaceTransaction(async client => {
    const session = await lockActiveWorkspace(client, scope.ownerId);
    scope.expiresAt = session.maxExpiresAt;
    return saveWebsiteDraft(scope, draft);
  });
}

function visibleDraft(draft: WebsiteDraft | null): WebsiteReview | null {
  if (!draft) return null;
  const { provider: _provider, institution: _institution, savedUrls: _saved, ...review } = draft;
  return review;
}

export async function websiteImportStatus(scope: ImportScope) {
  const [draft, allowance, library] = await Promise.all([readWebsiteDraft(scope), websiteAllowance(scope), sources(scope)]);
  return workspaceJson({
    draft: visibleDraft(draft), allowance, hosts: approvedWebsiteHosts(),
    savedUrls: library.flatMap(source => source.website ? [source.website.url] : []),
    slots: scope ? Math.max(0, WORKSPACE_MAX_SOURCES - library.filter(source => 'inherited' in source && !source.inherited).length) : null,
  });
}

function pageLimit(scope: ImportScope) {
  return scope ? WEBSITE_LIMIT.demoJob : WEBSITE_LIMIT.adminJob;
}

function readUrls(value: unknown, limit: number) {
  if (!Array.isArray(value) || !value.length || value.length > limit) {
    throw new WorkspaceError(`Choose between 1 and ${limit} page URLs.`, 400);
  }
  return [...new Set(value.map(value => requireWebsiteUrl(value).href))].map(value => new URL(value));
}

async function startWebsiteImport(scope: ImportScope, body: Record<string, unknown>, current: WebsiteDraft | null) {
  if (current?.status === 'running') throw new WorkspaceError('Finish the current import before starting another.', 409);
  const limit = pageLimit(scope);
  const draft: WebsiteDraft = { id: randomUUID(), status: 'review', pages: [], links: [], failed: 0 };
  const mode = body.mode;

  if (body.sourceId !== undefined) {
    const source = (await sources(scope)).find(source => source.id === body.sourceId);
    if (!source?.website || 'inherited' in source && source.inherited) throw new WorkspaceError('Website source not found.', 404);
    const start = requireWebsiteUrl(source.website.url);
    await reserveWebsiteImport(scope, 1, 1, 0);
    const result = await requestFirecrawl('/v2/scrape', { ...websiteScrapeOptions, url: start.href, maxAge: 0 });
    const page = readWebsitePage(result.data, [start]);
    if (!page || page.url !== start.href) throw new WorkspaceError('The saved URL did not return a readable page. Your existing source is still available.', 422);
    draft.pages = [{ ...page, changed: websiteDigest(page) !== source.website.digest }];
    draft.refresh = { id: source.id, fetchedAt: source.website.fetchedAt };
    draft.institution = source.website.institution;
    return draft;
  }

  const mapped = mode === 'batch' && body.id !== undefined;
  if (mapped && (current?.status !== 'choose' || current.id !== body.id)) {
    throw new WorkspaceError('This list of discovered pages has expired. Find pages again.', 409);
  }
  const institution = mapped ? current?.institution ?? '' : typeof body.institution === 'string' ? body.institution.trim() : '';
  if (institution.length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\x00-\x1f]/.test(institution)) {
    throw new WorkspaceError('Enter a valid institution name.', 400);
  }
  draft.institution = institution;
  const library = await sources(scope);
  if (scope && library.filter(source => 'inherited' in source && !source.inherited).length >= WORKSPACE_MAX_SOURCES) {
    throw new WorkspaceError('This workspace already has five custom sources.', 409);
  }

  if (mode === 'batch') {
    const starts = readUrls(body.urls, limit);
    if (mapped && starts.some(url => !current?.links.some(link => link.url === url.href))) {
      throw new WorkspaceError('Choose pages from the discovered list.', 400);
    }
    await reserveWebsiteImport(scope, starts.length, starts.length, 0);
    const job = await requestFirecrawl('/v2/batch/scrape', { ...websiteScrapeOptions, urls: starts.map(url => url.href), maxConcurrency: 2 });
    return attachProvider(draft, job.id, 'batch/scrape', starts, starts.length);
  }

  const start = requireWebsiteUrl(body.url);
  if (mode === 'map') {
    await reserveWebsiteImport(scope, 1, 0, 1);
    const query = typeof body.topic === 'string' ? body.topic.trim().slice(0, 100) : '';
    const result = await requestFirecrawl('/v2/map', { url: start.href, limit: 30, ...(query ? { search: query } : {}) });
    const links = new Map<string, string>();
    for (const item of Array.isArray(result.links) ? result.links.slice(0, 30) : []) {
      const url = approvedWebsiteUrl(item?.url);
      if (url && withinWebsiteScope(url, start)) links.set(url.href, typeof item.title === 'string' ? item.title.slice(0, 140) : url.pathname);
    }
    draft.links = [...links].map(([url, title]) => ({ url, title }));
    draft.status = 'choose';
    return draft;
  }
  if (mode === 'scrape') {
    await reserveWebsiteImport(scope, 1, 1, 0);
    const result = await requestFirecrawl('/v2/scrape', { ...websiteScrapeOptions, url: start.href });
    const page = readWebsitePage(result.data, [start]);
    if (!page) throw new WorkspaceError('This URL did not return a readable university page.', 422);
    draft.pages = [page];
    return draft;
  }
  if (mode === 'crawl') {
    if (!start.pathname.replace(/\/$/, '')) throw new WorkspaceError('Enter a section URL such as /admissions/.', 400);
    const pages = Number(body.limit);
    if (!Number.isInteger(pages) || pages < 1 || pages > limit) throw new WorkspaceError(`Choose a crawl limit from 1 to ${limit} pages.`, 400);
    await reserveWebsiteImport(scope, pages, pages, 0);
    const job = await requestFirecrawl('/v2/crawl', {
      url: start.href, limit: pages, includePaths: [websitePathPattern(start)], sitemap: 'skip', maxDiscoveryDepth: 2,
      allowExternalLinks: false, allowSubdomains: false, ignoreQueryParameters: true, maxConcurrency: 2,
      scrapeOptions: websiteScrapeOptions,
    });
    return attachProvider(draft, job.id, 'crawl', [start], pages);
  }
  throw new WorkspaceError('Choose a website import mode.', 400);
}

function attachProvider(draft: WebsiteDraft, id: unknown, path: string, starts: URL[], limit: number): WebsiteDraft {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,100}$/i.test(id)) throw new WorkspaceError('Firecrawl did not return a job ID.', 502);
  return { ...draft, status: 'running', provider: { path: `/v2/${path}/${id}`, starts: starts.map(url => url.href), limit, section: path === 'crawl' } };
}

async function pollWebsiteImport(draft: WebsiteDraft): Promise<WebsiteDraft> {
  const job = draft.provider;
  if (!job || draft.status !== 'running') return draft;
  const result = await requestFirecrawl(job.path);
  const pages = new Map(draft.pages.map(page => [page.url, page]));
  const failed = new Set(draft.failedUrls);
  const starts = job.starts.map(url => new URL(url));
  let part = result;
  // Bound pagination work to one result page per request. A job that is still
  // running can return the same pages again, so index them by URL.
  if (job.next) part = await requestFirecrawl(job.next);
  for (const document of Array.isArray(part.data) ? part.data.slice(0, job.limit) : []) {
    const page = readWebsitePage(document, starts, job.section);
    if (page && (pages.has(page.url) || pages.size < job.limit)) {
      pages.set(page.url, page);
      failed.delete(page.url);
    } else if (!page) {
      const original = approvedWebsiteUrl((document as FirecrawlDocument | null)?.metadata?.sourceURL);
      if (original && starts.some(start => withinWebsiteScope(original, start, job.section)) && !pages.has(original.href)) {
        failed.add(original.href);
      }
    }
  }
  const completed = Math.min(job.limit, Number(result.completed) || 0);
  const total = Math.min(job.limit, Number(result.total) || completed);
  const terminal = ['completed', 'failed', 'cancelled'].includes(result.status ?? '');
  const provider = { ...job, next: part.next };
  if (!terminal || part.next) return { ...draft, provider, pages: [...pages.values()], failedUrls: [...failed].slice(0, job.limit), completed, total };
  let rejected = 0;
  if (job.section) {
    const errors = await requestFirecrawl(`${job.path}/errors`).catch(() => null);
    rejected = Array.isArray(errors?.errors) ? errors.errors.length : 0;
    const reports = Array.isArray(errors?.errors) ? errors.errors.map(item => item?.url) : [];
    if (Array.isArray(errors?.robotsBlocked)) reports.push(...errors.robotsBlocked);
    for (const address of reports.slice(0, job.limit)) {
      const url = approvedWebsiteUrl(address);
      if (url && withinWebsiteScope(url, starts[0], true) && !pages.has(url.href)) failed.add(url.href);
    }
  }
  const expected = job.section ? Math.max(total + rejected, completed, result.status === 'completed' ? 0 : 1) : job.limit;
  const failedUrls = [...failed].slice(0, job.limit);
  return { ...draft, provider: undefined, status: 'review', pages: [...pages.values()], failedUrls, failed: Math.max(failedUrls.length, expected - pages.size) };
}

async function storePage(scope: ImportScope, page: WebsitePage, draft: WebsiteDraft, origin?: string) {
  const website: WebsiteSource = {
    url: page.url, title: page.title, fetchedAt: page.fetchedAt, digest: websiteDigest(page),
    ...(draft.institution ? { institution: draft.institution } : {}),
  };
  const library = await sources(scope);
  const existing = library.find(source => source.website?.url === website.url);
  if (existing?.website?.fetchedAt === website.fetchedAt && existing.website.digest === website.digest) return;
  if (draft.refresh && (existing?.id !== draft.refresh.id || existing.website?.fetchedAt !== draft.refresh.fetchedAt)) {
    throw new WorkspaceError('This source changed. Fetch a fresh preview before saving it.', 409);
  }
  const sheets = websiteSheets(page, draft.institution ?? '');
  if (!sheets.length) throw new WorkspaceError('The page has no text to save.', 422);
  sheets[0].website = website;
  if (!scope) {
    const previous = draft.refresh ? (await listPlatformSources()).find(source => source.id === draft.refresh?.id
      && source.website?.fetchedAt === draft.refresh.fetchedAt) : undefined;
    if (draft.refresh && !previous) throw new WorkspaceError('This source changed. Fetch a fresh preview before saving it.', 409);
    return savePlatformWebsite(page.title, sheets, website, previous);
  }
  const saved = await workspaceTransaction(async client => {
    await lockActiveWorkspace(client, scope.ownerId);
    const saved = await saveWorkspaceWebsite(client, scope.ownerId, page.title, sheets, draft.refresh);
    await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'upload')", [scope.ownerId]);
    return saved;
  });
  waitUntil(Promise.all([
    retireWorkspaceWebsiteVectors(scope.ownerId, saved.retired)
      .then(() => indexWorkspaceSource(scope.ownerId, saved.id, saved.rows)),
    publishWorkspace(scope.ownerId, { kind: 'sources', sourceId: saved.id, origin }),
  ]));
}

export async function websiteImportAction(request: NextRequest, scope: ImportScope) {
  if (!process.env.FIRECRAWL_API_KEY) throw new WorkspaceError('Website imports are unavailable.', 503);
  const body = await workspaceBody(request, 48_000);
  if (!body) throw new WorkspaceError('Choose a website import action.', 400);
  return withWebsiteImportLock(scope, randomUUID(), async () => {
    await verifyWorkspace(scope);
    const current = await readWebsiteDraft(scope);
    if (body.action === 'start') {
      const draft = await startWebsiteImport(scope, body, current);
      await persistDraft(scope, draft);
    } else {
      if (!current || body.id !== current.id) throw new WorkspaceError('This import preview has expired. Start a new import.', 409);
      if (body.action === 'poll') {
        const next = current.status === 'running' ? await pollWebsiteImport(current) : current;
        if (next !== current) await persistDraft(scope, next);
        if (body.response === 'progress') return workspaceJson({ draft: visibleDraft(next) });
      } else if (body.action === 'discard') {
        await discardWebsiteDraft(scope);
      } else if (body.action === 'save') {
        if (current.status === 'saved') return websiteImportStatus(scope);
        if (current.status !== 'review') throw new WorkspaceError('Wait for the page review before saving.', 409);
        const urls = new Set(Array.isArray(body.urls) ? body.urls : []);
        const selected = current.pages.filter(page => urls.has(page.url));
        if (!selected.length || selected.length !== urls.size) throw new WorkspaceError('Choose one or more reviewed pages to save.', 400);
        const saved = new Set(current.savedUrls);
        for (const page of selected) {
          if (saved.has(page.url)) continue;
          await storePage(scope, page, current, workspaceEventOrigin(request));
          saved.add(page.url);
          current.savedUrls = [...saved];
          await persistDraft(scope, current);
        }
        if (body.finish !== false) await persistDraft(scope, { ...current, status: 'saved', pages: [], saved: saved.size });
      } else {
        throw new WorkspaceError('Choose a website import action.', 400);
      }
    }
    return websiteImportStatus(scope);
  });
}
