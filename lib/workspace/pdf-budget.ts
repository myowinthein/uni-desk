import { redis } from '@/lib/redis';
import { WORKSPACE_PDF_PAGE_BUDGET } from './contracts';

const maxSitePagesPerMonth = 3000;
const budgetKey = (ownerId: string) => `pdf:{workspace-import}:pages:${ownerId}`;
const lockKey = (ownerId: string) => `pdf:{workspace-import}:lock:${ownerId}`;
const monthlyKey = () => `pdf:{workspace-import}:month:${new Date().toISOString().slice(0, 7)}`;

export async function reservePdfPages(ownerId: string, operation: string, pages: number, expiresAt: Date) {
  // Count submitted pages even if the parser fails, since the provider may have started a billable job.
  const result = await redis.eval<[string, number, number, number, number], number>(
    `local pages = tonumber(ARGV[2])
     if redis.call('EXISTS', KEYS[2]) == 1 then return 2 end
     if tonumber(redis.call('GET', KEYS[1]) or '0') + pages > tonumber(ARGV[3]) then return 3 end
     if tonumber(redis.call('GET', KEYS[3]) or '0') + pages > tonumber(ARGV[4]) then return 4 end
     redis.call('INCRBY', KEYS[1], pages)
     redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[5]))
     redis.call('INCRBY', KEYS[3], pages)
     redis.call('EXPIRE', KEYS[3], 2764800)
     redis.call('SET', KEYS[2], ARGV[1], 'EX', 75)
     return 1`,
    [budgetKey(ownerId), lockKey(ownerId), monthlyKey()],
    [operation, pages, WORKSPACE_PDF_PAGE_BUDGET, maxSitePagesPerMonth, Math.ceil(expiresAt.getTime() / 1000)],
  );
  return ([undefined, 'ok', 'busy', 'workspace', 'site'] as const)[result];
}

export function reserveCatalogPdfPages(pages: number) {
  return redis.eval<[number, number], number>(
    `local pages = tonumber(ARGV[1])
     if tonumber(redis.call('GET', KEYS[1]) or '0') + pages > tonumber(ARGV[2]) then return 0 end
     redis.call('INCRBY', KEYS[1], pages)
     redis.call('EXPIRE', KEYS[1], 2764800)
     return 1`,
    [monthlyKey()], [pages, maxSitePagesPerMonth],
  ).catch(() => null);
}

export function releasePdfImport(ownerId: string, operation: string) {
  return redis.eval<[string], number>(
    "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
    [lockKey(ownerId)], [operation],
  );
}

export async function clearWorkspacePdfBudget(email: string) {
  const ownerId = email.match(/^([a-f0-9-]+)@temporary\.invalid$/i)?.[1];
  if (ownerId) await redis.del(budgetKey(ownerId), lockKey(ownerId)).catch(() => {});
}
