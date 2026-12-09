import { redis } from './redis';
import { WEBSITE_LIMIT, type WebsiteAllowance, type WebsiteReview } from './website-source';
import { WorkspaceError } from './workspace/error';

export type ImportScope = { ownerId: string; expiresAt: Date } | null;
export type WebsiteDraft = WebsiteReview & {
  provider?: { path: string; starts: string[]; limit: number; section: boolean; next?: string };
  institution?: string;
  savedUrls?: string[];
};

const prefix = 'firecrawl:{website}';
const draftKey = (scope: ImportScope) => `${prefix}:draft:${scope?.ownerId ?? 'admin'}`;
const lockKey = (scope: ImportScope) => `${prefix}:lock:${scope?.ownerId ?? 'admin'}`;
const pageKey = (ownerId: string) => `${prefix}:pages:${ownerId}`;
const mapKey = (ownerId: string) => `${prefix}:maps:${ownerId}`;

function budgetKeys(scope: ImportScope) {
  const month = new Date().toISOString().slice(0, 7);
  return scope
    ? [`${prefix}:site:${month}`, `${prefix}:demo:${month}`, pageKey(scope.ownerId), mapKey(scope.ownerId)]
    : [`${prefix}:site:${month}`];
}

export async function websiteAllowance(scope: ImportScope): Promise<WebsiteAllowance> {
  const [site, demo, pages, maps] = await redis.mget<(number | null)[]>(...budgetKeys(scope));
  const remaining = (limit: number, used?: number | null) => Math.max(0, limit - Number(used ?? 0));
  return {
    site: remaining(WEBSITE_LIMIT.site, site),
    ...(scope ? {
      demo: remaining(WEBSITE_LIMIT.demo, demo),
      pages: remaining(WEBSITE_LIMIT.workspacePages, pages),
      maps: remaining(WEBSITE_LIMIT.workspaceMaps, maps),
    } : {}),
  };
}

export async function reserveWebsiteImport(scope: ImportScope, credits: number, pages: number, maps: number) {
  // Keep the reservation if Firecrawl's response is lost or a preview is discarded.
  const keys = budgetKeys(scope);
  const result = await redis.eval(
    `local cost = tonumber(ARGV[1])
     local pages = tonumber(ARGV[2])
     local maps = tonumber(ARGV[3])
     local expiresAt = tonumber(ARGV[8])
     local function over(key, amount, limit)
       return tonumber(redis.call('GET', key) or '0') + amount > tonumber(limit)
     end
     if over(KEYS[1], cost, ARGV[4]) then return 1 end
     if KEYS[2] then
       if over(KEYS[2], cost, ARGV[5]) then return 2 end
       if over(KEYS[3], pages, ARGV[6]) then return 3 end
       if over(KEYS[4], maps, ARGV[7]) then return 4 end
       redis.call('INCRBY', KEYS[2], cost)
       redis.call('EXPIRE', KEYS[2], 2764800)
       if pages > 0 then
         redis.call('INCRBY', KEYS[3], pages)
         redis.call('EXPIREAT', KEYS[3], expiresAt)
       end
       if maps > 0 then
         redis.call('INCRBY', KEYS[4], maps)
         redis.call('EXPIREAT', KEYS[4], expiresAt)
       end
     end
     redis.call('INCRBY', KEYS[1], cost)
     redis.call('EXPIRE', KEYS[1], 2764800)
     return 0`, keys,
    [credits, pages, maps, WEBSITE_LIMIT.site, WEBSITE_LIMIT.demo, WEBSITE_LIMIT.workspacePages, WEBSITE_LIMIT.workspaceMaps, scope ? Math.ceil(scope.expiresAt.getTime() / 1000) : 0],
  );
  if (result === 1) throw new WorkspaceError('Uni Desk has reached its monthly website import limit.', 429);
  if (result === 2) throw new WorkspaceError('Demo workspaces have reached the monthly website import limit.', 429);
  if (result === 3) throw new WorkspaceError('This workspace does not have enough page fetches left.', 429);
  if (result === 4) throw new WorkspaceError('This workspace has used its three website discovery runs.', 429);
  if (result !== 0) throw new WorkspaceError('Could not check the website import allowance.', 503);

  return () => redis.eval(
    `for i, key in ipairs(KEYS) do
       local used = tonumber(redis.call('GET', key) or '0')
       local refund = math.min(used, tonumber(ARGV[i]))
       if refund > 0 then redis.call('DECRBY', key, refund) end
     end
     return 0`, keys, [credits, credits, pages, maps],
  );
}

export function readWebsiteDraft(scope: ImportScope) {
  return redis.get<WebsiteDraft>(draftKey(scope));
}

export function discardWebsiteDraft(scope: ImportScope) {
  return redis.del(draftKey(scope));
}

export function saveWebsiteDraft(scope: ImportScope, draft: WebsiteDraft) {
  const seconds = scope ? Math.ceil((scope.expiresAt.getTime() - Date.now()) / 1000) : 3600;
  if (seconds <= 0) throw new WorkspaceError('This workspace has expired.', 401);
  return redis.set(draftKey(scope), draft, { ex: Math.min(seconds, 3600) });
}

export async function withWebsiteImportLock<T>(scope: ImportScope, token: string, run: () => Promise<T>) {
  const key = lockKey(scope);
  if (!(await redis.set(key, token, { nx: true, ex: 90 }))) throw new WorkspaceError('Another website import action is running. Try again shortly.', 409);
  try {
    return await run();
  } finally {
    await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", [key], [token]).catch(() => {});
  }
}

export function clearWorkspaceWebsiteImport(ownerId: string) {
  return redis.del(draftKey({ ownerId, expiresAt: new Date(0) }), pageKey(ownerId), mapKey(ownerId), lockKey({ ownerId, expiresAt: new Date(0) }));
}
