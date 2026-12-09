export type WebsiteSource = { url: string; title?: string; fetchedAt: string; digest: string; institution?: string };
export type WebsitePage = { url: string; title: string; markdown: string; fetchedAt: string; changed?: boolean };
export type WebsiteLink = { url: string; title: string };
export type WebsiteMode = 'scrape' | 'batch' | 'map' | 'crawl';
export type WebsiteAllowance = { site: number; demo?: number; pages?: number; maps?: number };
export type WebsiteImportIssue = 'page' | 'busy' | 'credits' | 'temporary' | 'preview' | 'unavailable';
export type WebsiteReview = {
  id: string;
  status: 'running' | 'review' | 'choose' | 'saved';
  pages: WebsitePage[];
  links: WebsiteLink[];
  failed: number;
  interrupted?: 'expired' | 'stopped';
  failedUrls?: string[];
  completed?: number;
  total?: number;
  refresh?: { id: string; fetchedAt: string };
  saved?: number;
};

export const WEBSITE_LIMIT = { adminJob: 20, demoJob: 5, workspacePages: 10, workspaceMaps: 3, site: 800, demo: 200 };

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

export function allowedWebsiteUrl(value: unknown, allowedHosts: readonly string[]) {
  const url = publicHttpsUrl(value);
  return url && !url.search && allowedHosts.includes(websiteHostKey(url.hostname)) ? url : null;
}
