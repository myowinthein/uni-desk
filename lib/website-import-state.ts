import { randomUUID } from 'node:crypto';
import { redis } from './redis';
import { RedisServiceError } from './redis-error';
import { WEBSITE_LIMIT, type WebsiteAllowance, type WebsiteReview } from './website-source';
import { WorkspaceError } from './workspace/error';

export type ImportScope = { ownerId: string; expiresAt: Date } | null;
export type WebsiteDraft = WebsiteReview & {
  provider?: { path: string; starts: string[]; limit: number; section: boolean; next?: string };
  institution?: string; // Older saved drafts may still contain this value.
  savedUrls?: string[];
};

const prefix = 'firecrawl:{website}';
const draftKey = (scope: ImportScope) => `${prefix}:draft:${scope?.ownerId ?? 'admin'}`;
const lockKey = (scope: ImportScope) => `${prefix}:lock:${scope?.ownerId ?? 'admin'}`;
const workspaceBudgetKeys = (ownerId: string) => [
  `${prefix}:credits:${ownerId}`, `${prefix}:pages:${ownerId}`, `${prefix}:maps:${ownerId}`,
];

function budgetKeys(scope: ImportScope) {
  const month = new Date().toISOString().slice(0, 7);
  const site = `${prefix}:site:${month}`;
  return scope ? [site, ...workspaceBudgetKeys(scope.ownerId)] : [site];
}

export async function websiteAllowance(scope: ImportScope): Promise<WebsiteAllowance> {
  const [site, workspace, legacyPages, legacyMaps] = await redis.mget<(number | null)[]>(...budgetKeys(scope));
  const workspaceUsed = Number(workspace ?? 0) + Number(legacyPages ?? 0) + Number(legacyMaps ?? 0);
  return {
    site: Math.max(0, WEBSITE_LIMIT.site - Number(site ?? 0)),
    ...(scope ? { workspace: Math.max(0, WEBSITE_LIMIT.workspaceCredits - workspaceUsed) } : {}),
  };
}

export async function reserveWebsiteImport(scope: ImportScope, credits: number) {
  // Keep the reservation if Firecrawl's response is lost or a preview is discarded.
  // The legacy counters expire with the workspace and count toward its credit allowance.
  const keys = budgetKeys(scope);
  const receipt = `${prefix}:reservation:${randomUUID()}`;
  const result = await retryWebsiteWrite(() => redis.eval(
    `if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
     local cost = tonumber(ARGV[1])
     local function used(key)
       return tonumber(redis.call('GET', key) or '0')
     end
     if used(KEYS[2]) + cost > tonumber(ARGV[2]) then return 1 end
     if KEYS[3] then
       local usedByWorkspace = used(KEYS[3]) + used(KEYS[4]) + used(KEYS[5])
       if usedByWorkspace + cost > tonumber(ARGV[3]) then return 2 end
       redis.call('INCRBY', KEYS[3], cost)
       redis.call('EXPIREAT', KEYS[3], tonumber(ARGV[4]))
     end
     redis.call('INCRBY', KEYS[2], cost)
     redis.call('EXPIRE', KEYS[2], 2764800)
     redis.call('SET', KEYS[1], '1', 'EX', 600)
     return 0`, [receipt, ...keys],
    [credits, WEBSITE_LIMIT.site, WEBSITE_LIMIT.workspaceCredits, scope ? Math.ceil(scope.expiresAt.getTime() / 1000) : 0],
  ));
  if (result === 1) throw new WorkspaceError('Uni Desk has reached its shared monthly website import limit.', 429);
  if (result === 2) throw new WorkspaceError('This workspace doesn’t have enough website import credits left.', 429);
  if (result !== 0) throw new WorkspaceError('Could not check the website import allowance.', 503);

  return () => retryWebsiteWrite(() => redis.eval(
    `if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
     for index = 2, #KEYS do
       local key = KEYS[index]
       local used = tonumber(redis.call('GET', key) or '0')
       local refund = math.min(used, tonumber(ARGV[1]))
       if refund > 0 then redis.call('DECRBY', key, refund) end
     end
     redis.call('DEL', KEYS[1])
     return 0`, [receipt, ...keys.slice(0, 2)], [credits],
  ));
}

export function readWebsiteDraft(scope: ImportScope) {
  return redis.get<WebsiteDraft>(draftKey(scope));
}

export function discardWebsiteDraft(scope: ImportScope) {
  return redis.del(draftKey(scope));
}

async function retryWebsiteWrite<T>(save: () => Promise<T>) {
  try { return await save(); }
  catch (error) {
    if (!(error instanceof RedisServiceError) || error.issue !== 'temporary') throw error;
    await new Promise(resolve => setTimeout(resolve, 300));
    return save();
  }
}

export function saveWebsiteDraft(scope: ImportScope, draft: WebsiteDraft) {
  // The import lock protects the same draft from concurrent actions during this retry.
  return retryWebsiteWrite(() => {
    const seconds = scope ? Math.ceil((scope.expiresAt.getTime() - Date.now()) / 1000) : 3600;
    if (seconds <= 0) throw new WorkspaceError('This workspace has expired.', 401);
    return redis.set(draftKey(scope), draft, { ex: Math.min(seconds, 3600) });
  });
}

export async function withWebsiteImportLock<T>(scope: ImportScope, token: string, run: () => Promise<T>) {
  const key = lockKey(scope);
  const acquired = await redis.set(key, token, { nx: true, ex: 90 }).catch(async error => {
    if (error instanceof RedisServiceError && error.outcomeUnknown && await redis.get(key).catch(() => null) === token) return 'OK';
    throw error;
  });
  if (!acquired) throw new WorkspaceError('Another website import action is running. Try again shortly.', 409);
  try {
    return await run();
  } finally {
    await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", [key], [token]).catch(() => {});
  }
}

export function clearWorkspaceWebsiteImport(ownerId: string) {
  const scope = { ownerId, expiresAt: new Date(0) };
  return redis.del(draftKey(scope), ...workspaceBudgetKeys(ownerId), lockKey(scope));
}
