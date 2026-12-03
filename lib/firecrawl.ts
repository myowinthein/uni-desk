import { createHash } from 'node:crypto';
import { WorkspaceError } from './workspace/error';
import type { WorkspaceSheet } from './workspace/contracts';
import { publicHttpsUrl, type WebsitePage } from './website-source';

const api = 'https://api.firecrawl.dev';
const maxPageText = 40_000;
const defaultHosts = 'bath.ac.uk,ox.ac.uk,cam.ac.uk,ed.ac.uk,mit.edu,stanford.edu,harvard.edu';
const hostKey = (host: string) => host.toLowerCase().replace(/^www\./, '');

export function approvedWebsiteHosts() {
  return [...new Set((process.env.FIRECRAWL_ALLOWED_HOSTS || defaultHosts).split(',').map(host => hostKey(host.trim()))
    .filter(host => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)))].sort();
}

export function approvedWebsiteUrl(value: unknown) {
  const url = publicHttpsUrl(value);
  if (!url || !approvedWebsiteHosts().includes(hostKey(url.hostname))) return null;
  // Keep the public page identity independent of tracking and arbitrary parameters.
  if (url.search) return null;
  return url;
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

export async function requestFirecrawl(path: string, body?: object): Promise<FirecrawlResponse> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new WorkspaceError('Website imports are unavailable.', 503);
  const target = new URL(path, api);
  if (target.origin !== api || !target.pathname.startsWith('/v2/')) throw new WorkspaceError('Could not read the website import status.', 502);
  let response: Response;
  try {
    response = await fetch(target, {
      method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(25_000), cache: 'no-store', redirect: 'error',
    });
  } catch {
    throw new WorkspaceError('Firecrawl did not respond. Check the import or try again later.', 503);
  }
  if (response.status === 402) throw new WorkspaceError('Firecrawl has reached its credit limit.', 429);
  if (response.status === 429) throw new WorkspaceError('Firecrawl is busy. Try again shortly.', 429);
  if (!response.ok) throw new WorkspaceError('Firecrawl could not read this page or job. Check the URL and try again.', 502);
  const result = await response.json().catch(() => null) as FirecrawlResponse | null;
  if (!result || result.success === false) throw new WorkspaceError('Firecrawl could not complete the website request.', 502);
  return result;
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
