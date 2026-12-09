export type WebsiteSource = { url: string; aliases?: string[]; title?: string; fetchedAt: string; digest: string; institution?: string };
export type WebsitePage = { url: string; aliases?: string[]; title: string; markdown: string; fetchedAt: string; changed?: boolean };
export type WebsiteLink = { url: string; title: string };
export type WebsiteMode = 'scrape' | 'batch' | 'map' | 'crawl';
export type WebsiteAllowance = { site: number; workspace?: number };
export type WebsiteImportIssue = 'page' | 'busy' | 'credits' | 'temporary' | 'preview' | 'unavailable' | 'already-saved';
export type WebsiteReview = {
  id: string;
  status: 'running' | 'review' | 'choose' | 'saved';
  pages: WebsitePage[];
  links: WebsiteLink[];
  fetchedUrls?: string[];
  skippedUrls?: string[];
  savedPageUrls?: string[];
  failed: number;
  interrupted?: 'expired' | 'stopped';
  failedUrls?: string[];
  retryInput?: { institution: string } & (
    { mode: 'batch'; urls: string[] } | { mode: 'crawl'; url: string; limit: number }
  );
  completed?: number;
  total?: number;
  refresh?: { id: string; fetchedAt: string };
  checkedAt?: string;
  saved?: number;
};

export function unchangedWebsitePage(draft: WebsiteReview | null | undefined) {
  const page = draft?.pages[0];
  return draft?.status === 'review' && draft.refresh && page?.changed === false ? page : null;
}

export const WEBSITE_LIMIT = { adminJob: 20, demoJob: 5, workspaceCredits: 13, site: 1000 };

export function splitWebsiteUrls(value: string) {
  return value.split(/,\s*(?=https?:\/\/)|\r\n?|\n/i).map(url => url.trim()).filter(Boolean);
}

export function websiteBatchUrl(value: unknown) {
  // The URL parser can treat another pasted address as part of the first path.
  if (typeof value !== 'string' || /[\r\n]|[,\s]\s*https?:\/\//i.test(value.trim())) return null;
  return websiteImportUrl(value);
}

export function publicHttpsUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export const websiteHostKey = (host: string) => host.toLowerCase().replace(/^www\./, '');

const dnsHostname = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z](?:[a-z\d-]{0,61}[a-z\d])?$/i;
const privateHostname = /(?:^|\.)(?:localhost|local|localdomain|internal|home\.arpa|test|invalid|example|onion)$/i;

export function websiteImportUrl(value: unknown) {
  const url = publicHttpsUrl(value);
  if (!url || url.search) return null;
  // Require a DNS hostname. Firecrawl resolves it and performs the network fetch.
  const hostname = url.hostname.replace(/\.$/, '');
  if (hostname.length > 253 || !dnsHostname.test(hostname) || privateHostname.test(hostname)) return null;
  url.hostname = hostname;
  return url;
}
