import { waitUntil } from '@vercel/functions';
import { randomUUID } from 'node:crypto';
import { firecrawlInterrupted, readWebsitePage, requestFirecrawl, requireWebsiteUrl, unreadableWebsitePage, websiteDigest, websiteImportUnavailable, websitePathPattern, websitePreviewExpired, websiteScrapeOptions, websiteSheets, withinWebsiteScope, WebsiteImportError, type FirecrawlDocument } from './firecrawl';
import { listPlatformSources } from './source-catalog';
import { addPlatformWebsiteAliases, savePlatformWebsite, updatePlatformWebsiteDate } from './source-catalog-admin';
import { discardWebsiteDraft, readWebsiteDraft, reserveWebsiteImport, saveWebsiteDraft, websiteAllowance, withWebsiteImportLock, type ImportScope, type WebsiteDraft } from './website-import-state';
import { unchangedWebsitePage, WEBSITE_LIMIT, websiteBatchUrl, websiteImportUrl, type WebsitePage, type WebsiteReview, type WebsiteSource } from './website-source';
import { workspaceTransaction } from './workspace/db';
import { WORKSPACE_MAX_SOURCES, type WorkspaceSource } from './workspace/contracts';
import { publishWorkspace, workspaceEventOrigin } from './workspace/events';
import { WorkspaceError, workspaceBody, workspaceJson } from './workspace/http';
import { WORKSPACE_MAX_INSTITUTION_LENGTH } from './workspace/institutions';
import { lockActiveWorkspace } from './workspace/source-upload';
import { recordWorkspaceVectorJobs } from './workspace/vector-job-store';
import { startWorkspaceVectorJobs } from './workspace/vector-jobs';
import { addWorkspaceWebsiteAliases, indexWorkspaceSource, listWorkspaceWebsiteSources, retireWorkspaceWebsiteVectors, saveWorkspaceWebsite, updateWorkspaceWebsiteDate } from './workspace/sources';
import type { NextRequest } from 'next/server';

async function sources(scope: ImportScope) {
  return scope ? listWorkspaceWebsiteSources(scope.ownerId) : listPlatformSources();
}

function canRefreshWebsite(source: Awaited<ReturnType<typeof sources>>[number]) {
  return !('inherited' in source && source.inherited) && !('removing' in source && source.removing);
}

type WebsiteLibrary = Awaited<ReturnType<typeof sources>>;

function savedWebsiteAddresses(library: WebsiteLibrary) {
  const addresses = new Map<string, WebsiteLibrary[number]>();
  for (const source of library) {
    const url = websiteImportUrl(source.website?.url);
    if (!url) continue;
    addresses.set(url.href, source);
    for (const value of source.website?.aliases ?? []) {
      const alias = websiteImportUrl(value);
      if (alias && !addresses.has(alias.href)) addresses.set(alias.href, source);
    }
  }
  return addresses;
}

async function rememberWebsiteAliases(scope: ImportScope, library: WebsiteLibrary, pages: WebsitePage[]) {
  const addresses = savedWebsiteAddresses(library);
  const updates = pages.flatMap(page => {
    const source = addresses.get(page.url);
    const url = source?.website?.url;
    const aliases = page.aliases?.filter(alias => !addresses.has(alias));
    return source && url && websiteImportUrl(url)?.href === page.url && aliases?.length
      ? [{ id: source.id, url, aliases }] : [];
  });
  if (!updates.length) return;
  if (!scope) {
    await Promise.all(updates.map(({ id, url, aliases }) => addPlatformWebsiteAliases(id, url, aliases)));
    return;
  }
  await workspaceTransaction(async client => {
    await lockActiveWorkspace(client, scope.ownerId);
    for (const { id, url, aliases } of updates) {
      await addWorkspaceWebsiteAliases(client, scope.ownerId, id, url, aliases);
    }
  });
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
  const { provider: _provider, institution: _institution, savedUrls, ...review } = draft;
  return { ...review, ...(savedUrls?.length ? { savedPageUrls: savedUrls } : {}) };
}

export async function websiteImportStatus(scope: ImportScope, saved?: { urls: Set<string>; workspaceSources: WorkspaceSource[] }) {
  const [draft, allowance, library] = await Promise.all([readWebsiteDraft(scope), websiteAllowance(scope), sources(scope)]);
  const websites = [...savedWebsiteAddresses(library)];
  return workspaceJson({
    draft: visibleDraft(draft), allowance,
    savedUrls: websites.map(([url]) => url),
    refreshableWebsiteIds: Object.fromEntries(websites.filter(([, source]) => canRefreshWebsite(source)).map(([url, source]) => [url, source.id])),
    slots: scope ? Math.max(0, WORKSPACE_MAX_SOURCES - library.filter(source => 'inherited' in source && !source.inherited).length) : null,
    ...(saved && { savedSources: scope ? saved.workspaceSources
      : library.filter(source => source.website && saved.urls.has(source.website.url)) }),
  });
}

function pageLimit(scope: ImportScope) {
  return scope ? WEBSITE_LIMIT.demoJob : WEBSITE_LIMIT.adminJob;
}

function readUrls(value: unknown, limit: number) {
  if (!Array.isArray(value) || !value.length || value.length > limit) {
    throw new WorkspaceError(`Choose between 1 and ${limit} page URLs.`, 400);
  }
  const urls = new Map<string, URL>();
  for (const [index, entry] of value.entries()) {
    const url = websiteBatchUrl(entry);
    if (!url) throw new WorkspaceError(`URL ${index + 1} must be a public HTTPS page without query parameters.`, 400);
    urls.set(url.href, url);
  }
  return [...urls.values()];
}

async function startFirecrawl(scope: ImportScope, path: string, body: object, credits: number) {
  const release = await reserveWebsiteImport(scope, credits);
  try {
    return await requestFirecrawl(path, body);
  } catch (error) {
    if (error instanceof WebsiteImportError && error.rejectedBeforeWork) {
      await release().catch(() => console.warn('Could not release the website import allowance'));
    }
    throw error;
  }
}

async function startWebsiteImport(scope: ImportScope, body: Record<string, unknown>, current: WebsiteDraft | null) {
  if (current?.status === 'running') throw new WorkspaceError('Finish the current import before starting another.', 409);
  const limit = pageLimit(scope);
  let draft: WebsiteDraft = { id: randomUUID(), status: 'review', pages: [], links: [], failed: 0 };
  const mode = body.mode;

  if (body.sourceId !== undefined) {
    const source = (await sources(scope)).find(source => source.id === body.sourceId);
    if (!source?.website || !canRefreshWebsite(source)) throw new WorkspaceError('Website source not found.', 404);
    const start = requireWebsiteUrl(source.website.url);
    const result = await startFirecrawl(scope, '/v2/scrape', { ...websiteScrapeOptions, url: start.href, maxAge: 0 }, 1);
    const page = readWebsitePage(result.data, [start]);
    if (!page || page.url !== start.href) throw new WorkspaceError('The saved URL did not return a readable page. Your existing source is still available.', 422);
    draft.pages = [{ ...page, changed: websiteDigest(page) !== source.website.digest }];
    draft.refresh = { id: source.id, fetchedAt: source.website.fetchedAt };
    draft.institution = source.website.institution;
    return draft;
  }

  const mapped = mode === 'batch' && body.id !== undefined;
  if (mapped && (!current?.links.length || current.id !== body.id || !['choose', 'review'].includes(current.status))) {
    throw websitePreviewExpired();
  }
  const institution = mapped ? current?.institution ?? '' : typeof body.institution === 'string' ? body.institution.trim() : '';
  if (institution.length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\x00-\x1f]/.test(institution)) {
    throw new WorkspaceError('Enter a valid institution name.', 400);
  }
  draft.institution = institution;
  const library = await sources(scope);
  const enteredUrls = mode === 'batch' ? readUrls(body.urls, limit) : [requireWebsiteUrl(body.url)];
  const savedUrls = savedWebsiteAddresses(library);
  const newUrls = enteredUrls.filter(url => !savedUrls.has(url.href));
  if ((mode === 'scrape' || mode === 'batch') && !newUrls.length) {
    const message = enteredUrls.length === 1 ? 'This page is already saved.' : 'All these pages are already saved.';
    throw new WebsiteImportError(message, 409, 'already-saved');
  }
  if (scope && library.filter(source => 'inherited' in source && !source.inherited).length >= WORKSPACE_MAX_SOURCES) {
    throw new WorkspaceError('This workspace already has five custom sources.', 409);
  }

  if (mode === 'batch') {
    const previouslySkipped = !mapped && body.skippedUrls !== undefined ? readUrls(body.skippedUrls, limit) : [];
    const inputUrls = [...new Set([...enteredUrls, ...previouslySkipped].map(url => url.href))];
    const skippedUrls = inputUrls.filter(url => savedUrls.has(url));
    let starts = newUrls;
    if (mapped && current) {
      if (enteredUrls.some(url => !current.links.some(link => link.url === url.href))) {
        throw new WorkspaceError('Choose pages from the discovered list.', 400);
      }
      const unavailable = new Set([
        ...(current.fetchedUrls ?? []), ...current.pages.map(page => page.url),
      ]);
      starts = starts.filter(url => !unavailable.has(url.href));
      if (!starts.length) throw new WorkspaceError('Choose a page that hasn’t been fetched or saved.', 400);
      draft = {
        ...draft,
        links: current.links, pages: current.pages, fetchedUrls: current.fetchedUrls,
        failedUrls: current.failedUrls, failed: current.failed, savedUrls: current.savedUrls,
        skippedUrls: [...new Set([...(current.skippedUrls ?? []), ...skippedUrls])],
      };
    }
    const job = await startFirecrawl(scope, '/v2/batch/scrape', {
      ...websiteScrapeOptions, urls: starts.map(url => url.href), maxConcurrency: 2,
    }, starts.length);
    if (!mapped) {
      draft.retryInput = { mode: 'batch', urls: inputUrls, institution };
      if (skippedUrls.length) draft.skippedUrls = skippedUrls;
    }
    return attachProvider({ ...draft, total: starts.length }, job.id, 'batch/scrape', starts, starts.length);
  }

  const [start] = enteredUrls;
  if (mode === 'map') {
    const query = typeof body.topic === 'string' ? body.topic.trim().slice(0, 100) : '';
    const result = await startFirecrawl(scope, '/v2/map', { url: start.href, limit: 30, ...(query ? { search: query } : {}) }, 1);
    if (!Array.isArray(result.links)) throw firecrawlInterrupted(true);
    const links = new Map<string, string>();
    for (const item of result.links.slice(0, 30)) {
      const url = websiteImportUrl(item?.url);
      if (url && withinWebsiteScope(url, start)) links.set(url.href, typeof item.title === 'string' ? item.title : url.pathname);
    }
    draft.links = [...links].map(([url, title]) => ({ url, title }));
    draft.status = 'choose';
    return draft;
  }
  if (mode === 'scrape') {
    const result = await startFirecrawl(scope, '/v2/scrape', { ...websiteScrapeOptions, url: start.href }, 1);
    const page = readWebsitePage(result.data, [start]);
    if (!page) throw unreadableWebsitePage();
    if (savedUrls.get(page.url)?.website?.url === page.url) {
      await rememberWebsiteAliases(scope, library, [page]);
      throw new WebsiteImportError('This page is already saved.', 409, 'already-saved');
    }
    draft.pages = [page];
    return draft;
  }
  if (mode === 'crawl') {
    if (!start.pathname.replace(/\/$/, '')) throw new WorkspaceError('Enter a section URL such as /admissions/.', 400);
    const pages = Number(body.limit);
    if (!Number.isInteger(pages) || pages < 1 || pages > limit) throw new WorkspaceError(`Choose a crawl limit from 1 to ${limit} pages.`, 400);
    const job = await startFirecrawl(scope, '/v2/crawl', {
      url: start.href, limit: pages, includePaths: [websitePathPattern(start)], sitemap: 'skip', maxDiscoveryDepth: 2,
      allowExternalLinks: false, allowSubdomains: false, ignoreQueryParameters: true, maxConcurrency: 2,
      scrapeOptions: websiteScrapeOptions,
    }, pages);
    draft.retryInput = { mode: 'crawl', url: start.href, limit: pages, institution };
    return attachProvider(draft, job.id, 'crawl', [start], pages);
  }
  throw new WorkspaceError('Choose a website import mode.', 400);
}

function attachProvider(draft: WebsiteDraft, id: unknown, path: string, starts: URL[], limit: number): WebsiteDraft {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,100}$/i.test(id)) throw firecrawlInterrupted(true);
  return { ...draft, status: 'running', provider: { path: `/v2/${path}/${id}`, starts: starts.map(url => url.href), limit, section: path === 'crawl' } };
}

async function pollWebsiteImport(draft: WebsiteDraft): Promise<WebsiteDraft> {
  const job = draft.provider;
  if (!job || draft.status !== 'running') return draft;
  // Fetch at most one result page alongside the job status, leaving time to read any failure report.
  const [result, nextPage] = await Promise.all([requestFirecrawl(job.path), job.next ? requestFirecrawl(job.next) : undefined]);
  const terminal = ['completed', 'failed', 'cancelled'].includes(result.status ?? '');
  if (!terminal && !['scraping', 'queued', 'pending', 'processing'].includes(result.status ?? '')) throw firecrawlInterrupted(false);
  const pages = new Map(draft.pages.map(page => [page.url, page]));
  const failed = new Set(draft.failedUrls);
  const starts = job.starts.map(url => new URL(url));
  const discoveryBatch = !job.section && draft.links.length > 0;
  const fetchedUrls = new Set(draft.fetchedUrls);
  const part = nextPage ?? result;
  for (const document of Array.isArray(part.data) ? part.data.slice(0, job.limit) : []) {
    const page = readWebsitePage(document, starts, job.section);
    const metadata = (document as FirecrawlDocument | null)?.metadata;
    if (page) {
      const previous = pages.get(page.url);
      if (!previous && !discoveryBatch && pages.size >= job.limit) continue;
      const aliases = [...new Set([...(previous?.aliases ?? []), ...(page.aliases ?? [])])];
      const kept = discoveryBatch && previous ? previous : page;
      pages.set(page.url, aliases.length ? { ...kept, aliases } : kept);
      failed.delete(page.url);
      if (job.section) continue;
      const source = websiteImportUrl(metadata?.sourceURL ?? metadata?.url);
      if (!source) continue;
      const start = starts.find(url => url.href === source.href)
        ?? starts.find(url => url.pathname === source.pathname && withinWebsiteScope(source, url));
      if (start) {
        fetchedUrls.add(start.href);
        failed.delete(start.href);
      }
    } else if (!discoveryBatch) {
      const original = websiteImportUrl(metadata?.sourceURL);
      if (original) {
        const start = starts.find(start => withinWebsiteScope(original, start, job.section)
          && (job.section || original.pathname === start.pathname));
        const failedUrl = job.section ? original.href : start?.href;
        if (start && failedUrl && !pages.has(failedUrl) && !fetchedUrls.has(failedUrl)) failed.add(failedUrl);
      }
    }
  }
  const completed = Math.min(job.limit, Number(result.completed) || 0);
  const total = job.section ? Math.min(job.limit, Number(result.total) || completed) : job.limit;
  const provider = { ...job, next: part.next };
  if (discoveryBatch) {
    const finished = terminal && !part.next;
    if (finished) {
      for (const url of job.starts) {
        if (!fetchedUrls.has(url)) failed.add(url);
      }
    }
    return {
      ...draft, status: finished ? 'review' : 'running', provider: finished ? undefined : provider,
      ...(finished && result.status !== 'completed' ? { interrupted: 'stopped' as const } : {}),
      pages: [...pages.values()], fetchedUrls: [...fetchedUrls], failedUrls: [...failed], failed: failed.size, completed, total,
    };
  }
  if (!terminal || part.next) return { ...draft, provider, pages: [...pages.values()], fetchedUrls: [...fetchedUrls],
    failedUrls: [...failed].slice(0, job.limit), completed, total };
  const successful = job.section ? pages.size : starts.filter(start => fetchedUrls.has(start.href) || pages.has(start.href)).length;
  const errors = job.section || failed.size < job.limit - successful
    ? await requestFirecrawl(`${job.path}/errors`).catch(() => null)
    : null;
  const reports = Array.isArray(errors?.errors) ? errors.errors.map(item => item?.url) : [];
  const rejected = reports.length;
  if (Array.isArray(errors?.robotsBlocked)) reports.push(...errors.robotsBlocked);
  for (const address of reports.slice(0, job.limit)) {
    const url = websiteImportUrl(address);
    if (url && !pages.has(url.href) && !fetchedUrls.has(url.href)
      && starts.some(start => job.section ? withinWebsiteScope(url, start, true) : url.href === start.href)) {
      failed.add(url.href);
    }
  }
  if (!job.section) {
    for (const start of starts) {
      if (!fetchedUrls.has(start.href) && !pages.has(start.href)) failed.add(start.href);
    }
  }
  const expected = job.section ? Math.max(total + rejected, completed, result.status === 'completed' ? 0 : 1) : job.limit;
  const failedUrls = [...failed].slice(0, job.limit);
  return {
    ...draft, provider: undefined, status: 'review', pages: [...pages.values()], fetchedUrls: [...fetchedUrls], failedUrls,
    failed: Math.max(failedUrls.length, expected - successful),
    ...(result.status === 'completed' ? {} : { interrupted: 'stopped' }),
  };
}

async function storePage(scope: ImportScope, page: WebsitePage, draft: WebsiteDraft, origin?: string) {
  const library = await sources(scope);
  const existing = library.find(source => source.website?.url === page.url);
  const aliases = [...new Set([...(existing?.website?.aliases ?? []), ...(page.aliases ?? [])])];
  const website: WebsiteSource = {
    url: page.url, title: page.title, fetchedAt: page.fetchedAt, digest: websiteDigest(page),
    ...(aliases.length ? { aliases } : {}),
    ...(draft.institution ? { institution: draft.institution } : {}),
  };
  if (existing?.website?.fetchedAt === website.fetchedAt && existing.website.digest === website.digest) return;
  if (draft.refresh && (existing?.id !== draft.refresh.id || existing.website?.fetchedAt !== draft.refresh.fetchedAt)) {
    throw new WorkspaceError('This source changed. Fetch a fresh preview before saving it.', 409);
  }
  if (draft.refresh && existing?.website?.digest === website.digest) {
    const { id, fetchedAt } = draft.refresh;
    if (!scope) {
      await updatePlatformWebsiteDate(id, fetchedAt, website.fetchedAt);
      return;
    }
    const source = await workspaceTransaction(async client => {
      await lockActiveWorkspace(client, scope.ownerId);
      return updateWorkspaceWebsiteDate(client, scope.ownerId, id, fetchedAt, website.fetchedAt);
    });
    waitUntil(publishWorkspace(scope.ownerId, { kind: 'sources', source, origin }));
    return source;
  }
  const sheets = websiteSheets(page, draft.institution ?? '');
  if (!sheets.length) throw new WorkspaceError('The page has no text to save.', 422);
  sheets[0].website = website;
  if (!scope) {
    const previous = draft.refresh ? (await listPlatformSources()).find(source => source.id === draft.refresh?.id
      && source.website?.fetchedAt === draft.refresh.fetchedAt) : undefined;
    if (draft.refresh && !previous) throw new WorkspaceError('This source changed. Fetch a fresh preview before saving it.', 409);
    await savePlatformWebsite(page.title, sheets, website, previous);
    return;
  }
  const saved = await workspaceTransaction(async client => {
    await lockActiveWorkspace(client, scope.ownerId);
    const saved = await saveWorkspaceWebsite(client, scope.ownerId, page.title, sheets, draft.refresh);
    await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'upload')", [scope.ownerId]);
    const vectorJobs = await recordWorkspaceVectorJobs(client, scope.ownerId, [
      { kind: 'retire', sourceId: saved.source.id, rowIds: saved.retired },
      { kind: 'index', sourceId: saved.source.id, rowIds: saved.rows.map(row => row.id) },
    ]);
    return { ...saved, vectorJobs };
  });
  waitUntil(Promise.all([
    saved.vectorJobs ? startWorkspaceVectorJobs(saved.vectorJobs) : retireWorkspaceWebsiteVectors(scope.ownerId, saved.retired)
      .then(() => indexWorkspaceSource(scope.ownerId, saved.source.id, saved.rows)),
    publishWorkspace(scope.ownerId, { kind: 'sources', sourceId: saved.source.id, origin }),
  ]));
  return saved.source;
}

async function finishUnchangedCheck(scope: ImportScope, page: WebsitePage, draft: WebsiteDraft, origin?: string) {
  const source = await storePage(scope, page, draft, origin).catch(async error => {
    if (error instanceof WorkspaceError && [404, 409].includes(error.status)) await discardWebsiteDraft(scope);
    throw error;
  });
  await persistDraft(scope, { ...draft, status: 'saved', pages: [], checkedAt: page.fetchedAt });
  return websiteImportStatus(scope, { urls: new Set([page.url]), workspaceSources: source ? [source] : [] });
}

async function updateWebsiteImport(request: NextRequest, scope: ImportScope) {
  const body = await workspaceBody(request, 48_000);
  if (!body) throw new WorkspaceError('Choose a website import action.', 400);
  return withWebsiteImportLock(scope, randomUUID(), async () => {
    await verifyWorkspace(scope);
    const current = await readWebsiteDraft(scope);
    if (body.action === 'start') {
      if (!process.env.FIRECRAWL_API_KEY) throw websiteImportUnavailable();
      const draft = await startWebsiteImport(scope, body, current);
      await persistDraft(scope, draft);
      const unchanged = unchangedWebsitePage(draft);
      if (unchanged) return finishUnchangedCheck(scope, unchanged, draft, workspaceEventOrigin(request));
    } else {
      if (!current || body.id !== current.id) throw websitePreviewExpired();
      if (body.action === 'poll') {
        const next = await pollWebsiteImport(current).catch(error => {
          if (!(error instanceof WebsiteImportError) || error.issue !== 'preview') throw error;
          // The provider no longer has the job, but the pages already stored in this draft can still be saved.
          return {
            ...current, status: 'review', provider: undefined, interrupted: 'expired',
            failed: Math.max(current.failed, current.failedUrls?.length ?? 0),
          } satisfies WebsiteDraft;
        });
        if (next !== current) {
          if (next.status === 'review' && next.pages.some(page => page.aliases?.length)) {
            await rememberWebsiteAliases(scope, await sources(scope), next.pages);
          }
          await persistDraft(scope, next);
        }
        if (body.response === 'progress') return workspaceJson({ draft: visibleDraft(next) });
      } else if (body.action === 'discard') {
        await discardWebsiteDraft(scope);
      } else if (body.action === 'save') {
        if (current.status === 'saved') return websiteImportStatus(scope);
        if (current.status !== 'review') throw new WorkspaceError('Wait for the page review before saving.', 409);
        const urls = new Set(Array.isArray(body.urls) ? body.urls : []);
        const selected = current.pages.filter(page => urls.has(page.url));
        if (!selected.length || selected.length !== urls.size) throw new WorkspaceError('Choose one or more reviewed pages to save.', 400);
        const unchanged = unchangedWebsitePage(current);
        if (unchanged) return finishUnchangedCheck(scope, unchanged, current, workspaceEventOrigin(request));
        const saved = new Set(current.savedUrls);
        const workspaceSources: WorkspaceSource[] = [];
        for (const page of selected) {
          if (saved.has(page.url)) continue;
          const source = await storePage(scope, page, current, workspaceEventOrigin(request));
          if (source) workspaceSources.push(source);
          saved.add(page.url);
          current.savedUrls = [...saved];
          await persistDraft(scope, current);
        }
        if (body.finish !== false) await persistDraft(scope, { ...current, status: 'saved', pages: [], saved: saved.size });
        return websiteImportStatus(scope, { urls, workspaceSources });
      } else {
        throw new WorkspaceError('Choose a website import action.', 400);
      }
    }
    return websiteImportStatus(scope);
  });
}

export async function websiteImportAction(request: NextRequest, scope: ImportScope) {
  try {
    return await updateWebsiteImport(request, scope);
  } catch (error) {
    if (!(error instanceof WebsiteImportError)) throw error;
    return workspaceJson({ error: error.message, issue: error.issue, retryAfter: error.retryAfter }, error.status);
  }
}
