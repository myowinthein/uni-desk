import { firecrawlInterrupted, readWebsitePage, requestFirecrawl, withinWebsiteScope, type FirecrawlDocument } from './firecrawl';
import type { WebsiteDraft } from './website-import-state';
import { websiteImportUrl } from './website-source';

export function attachProvider(draft: WebsiteDraft, id: unknown, path: string, starts: URL[], limit: number): WebsiteDraft {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,100}$/i.test(id)) throw firecrawlInterrupted(true);
  return { ...draft, status: 'running', provider: { path: `/v2/${path}/${id}`, starts: starts.map(url => url.href), limit, section: path === 'crawl' } };
}

export async function pollWebsiteImport(draft: WebsiteDraft): Promise<WebsiteDraft> {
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
