import { createHash } from 'node:crypto';
import { WorkspaceError } from './workspace/error';
import type { WorkspaceSheet } from './workspace/contracts';
import { allowedWebsiteUrl, websiteHostKey as hostKey, type WebsiteImportIssue, type WebsitePage } from './website-source';

const api = 'https://api.firecrawl.dev';
const maxPageText = 40_000;
const defaultHosts = 'bath.ac.uk,ox.ac.uk,cam.ac.uk,ed.ac.uk,mit.edu,stanford.edu,harvard.edu';

export function approvedWebsiteHosts() {
  return [...new Set((process.env.FIRECRAWL_ALLOWED_HOSTS || defaultHosts).split(',').map(host => hostKey(host.trim()))
    .filter(host => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)))].sort();
}

export function approvedWebsiteUrl(value: unknown) {
  return allowedWebsiteUrl(value, approvedWebsiteHosts());
}

export function requireWebsiteUrl(value: unknown) {
  const url = approvedWebsiteUrl(value);
  if (!url) throw new WorkspaceError('Enter a public HTTPS page from an approved university, without URL parameters.', 400);
  return url;
}

export function withinWebsiteScope(candidate: URL, start: URL, section = false) {
  if (hostKey(candidate.hostname) !== hostKey(start.hostname)) return false;
  const path = start.pathname.replace(/\/$/, '');
  return !section || candidate.pathname === path || candidate.pathname.startsWith(path + '/');
}

export function websitePathPattern(url: URL) {
  const path = url.pathname.replace(/\/$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return '^' + path + '(?:/|$)';
}

export type FirecrawlDocument = { markdown?: string; metadata?: { title?: string; sourceURL?: string; url?: string; statusCode?: number; contentType?: string; error?: string } };
export type FirecrawlResponse = {
  id?: string; status?: string; success?: boolean; next?: string; total?: number; completed?: number;
  data?: unknown; links?: { url?: string; title?: string }[];
  errors?: { url?: string }[]; robotsBlocked?: string[];
};

export class WebsiteImportError extends WorkspaceError {
  constructor(message: string, status: number, readonly issue: WebsiteImportIssue,
    readonly retryAfter?: number, readonly rejectedBeforeWork = false) {
    super(message, status);
  }
}

export function websiteImportUnavailable() {
  return new WebsiteImportError('Website imports are unavailable. Contact the site owner.', 503, 'unavailable');
}

export function websitePreviewExpired() {
  return new WebsiteImportError('This preview is no longer available. Start a new preview.', 409, 'preview');
}

export function unreadableWebsitePage() {
  return new WebsiteImportError('This page couldn’t be read. Try a different public page from the institution’s website.', 422, 'page');
}

export function firecrawlInterrupted(starting: boolean) {
  const message = starting
    ? 'We couldn’t confirm the import started. Check its status before trying again.'
    : 'Couldn’t check import progress. Try again shortly.';
  return new WebsiteImportError(message, 503, 'temporary');
}

function firecrawlError(response: Response, failure: Record<string, unknown> | null, target: URL, starting: boolean) {
  const { status } = response;
  const code = typeof failure?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(failure.code) ? failure.code : undefined;
  const message = typeof failure?.error === 'string' ? failure.error : '';
  // Provider messages can contain submitted URLs. Log only the status and machine-readable code.
  console.warn('Firecrawl request failed', { status, code });
  const rejectedBeforeWork = starting && !failure?.jobId;
  if (status === 429) {
    const seconds = Number(response.headers.get('Retry-After'));
    const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 2_147_483 ? seconds : undefined;
    return new WebsiteImportError('Website imports are busy.', 429, 'busy', retryAfter, rejectedBeforeWork);
  }
  if (status === 402) {
    return new WebsiteImportError('Website import credits are unavailable. The site owner can check the Firecrawl balance.', 429, 'credits', undefined, rejectedBeforeWork);
  }
  if (status === 404 && !starting) return websitePreviewExpired();
  if (starting && status === 413 && target.pathname === '/v2/batch/scrape') {
    return new WebsiteImportError('This request is too large. Try fewer URLs at a time.', 413, 'page');
  }
  if (starting && (code === 'UNSUPPORTED_SITE' || code === 'INVALID_URL' || code === 'SCRAPE_PROMPT_INJECTION_DETECTED'
    || code === 'THIRD_PARTY_DATA_UNSUPPORTED_URL' || code === 'THIRD_PARTY_DATA_NOT_FOUND'
    || status === 400 && /^invalid url\b/i.test(message) || status === 403 && /do not support this site/i.test(message))) {
    return unreadableWebsitePage();
  }
  if (status === 408 && starting && (target.pathname === '/v2/scrape' || target.pathname === '/v2/map')) {
    return new WebsiteImportError('The website took too long to respond. Try again in a moment.', 503, 'temporary');
  }
  if (status === 408 || status >= 500 || response.ok) return firecrawlInterrupted(starting);
  return websiteImportUnavailable();
}

export async function requestFirecrawl(path: string, body?: object): Promise<FirecrawlResponse> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw websiteImportUnavailable();
  const target = new URL(path, api);
  if (target.origin !== api || !target.pathname.startsWith('/v2/')) throw websiteImportUnavailable();
  let response: Response;
  try {
    response = await fetch(target, {
      method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25_000), cache: 'no-store', redirect: 'error',
    });
  } catch {
    console.warn('Firecrawl did not respond');
    throw firecrawlInterrupted(Boolean(body));
  }
  const data: unknown = await response.json().catch(() => null);
  const result = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  if (!response.ok || !result || result.success === false) throw firecrawlError(response, result, target, Boolean(body));
  return result as FirecrawlResponse;
}

export const websiteScrapeOptions = { formats: ['markdown'], onlyMainContent: true, parsers: [], timeout: 20_000 };

export function readWebsitePage(document: unknown, starts: URL[], section = false): WebsitePage | null {
  if (!document || typeof document !== 'object') return null;
  const { markdown, metadata } = document as FirecrawlDocument;
  const final = approvedWebsiteUrl(metadata?.url ?? metadata?.sourceURL);
  const source = approvedWebsiteUrl(metadata?.sourceURL ?? metadata?.url);
  const status = metadata?.statusCode;
  if (!final || !source || !starts.some(start => withinWebsiteScope(final, start, section)
    && (section ? withinWebsiteScope(source, start, true) : source.pathname === start.pathname && withinWebsiteScope(source, start)))) return null;
  if (status !== undefined && (status < 200 || status >= 300) || metadata?.error) return null;
  if (metadata?.contentType && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(metadata.contentType)) return null;
  const clean = typeof markdown === 'string' ? markdown.replace(/\0/g, '').trim() : '';
  if (!clean || clean.length > maxPageText) return null;
  const title = typeof metadata?.title === 'string' ? metadata.title.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
  return { url: final.href, title: title || final.hostname, markdown: clean, fetchedAt: new Date().toISOString() };
}

export function websiteDigest(page: WebsitePage) {
  return createHash('sha256').update(JSON.stringify([page.title, page.markdown])).digest('hex');
}

export function websiteSheets(page: WebsitePage, institution: string): WorkspaceSheet[] {
  const sections: WorkspaceSheet[] = [];
  let title = '';
  let lines: string[] = [];
  let fence = '';
  function flush() {
    let text = lines.join('\n').trim();
    const rows: string[][] = [];
    while (text) {
      let end = Math.min(950, text.length);
      if (end < text.length) {
        const newline = text.lastIndexOf('\n', end);
        const space = text.lastIndexOf(' ', end);
        if (newline > 400) end = newline;
        else if (space > 400) end = space;
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      }
      const value = text.slice(0, end).trim();
      rows.push(institution ? [institution, value] : [value]);
      text = text.slice(end).trimStart();
    }
    if (rows.length) sections.push({ name: title, headers: institution ? ['Institution', 'Content'] : ['Content'], rows });
    lines = [];
  }
  for (const line of page.markdown.split('\n')) {
    const marker = line.match(/^\s*(```+|~~~+)/)?.[1];
    if (marker) fence = fence === '' ? marker[0] : fence === marker[0] ? '' : fence;
    const heading = !fence && line.match(/^#{1,6}\s+(.+)/);
    if (heading && sections.length < 80) {
      flush();
      title = heading[1].trim().slice(0, 160);
      lines.push(line);
    } else lines.push(line);
  }
  flush();
  // Workspace row labels use the sheet name as part of the key.
  const names = new Set<string>();
  for (const section of sections) {
    const base = section.name;
    let n = 2;
    while (names.has(section.name)) section.name = `${base || 'Section'} (${n++})`;
    names.add(section.name);
  }
  return sections;
}
