import { redis } from '@/lib/redis';
import { WorkspaceError } from './error';

export const SPREADSHEET_WORKSPACE_CREDITS = 5;
const monthlyCredits = 1000;
const spreadsheetWorkspaceKey = (ownerId: string) => `parse:{spreadsheet}:workspace:${ownerId}`;

export async function reserveSpreadsheetCredits(
  credits: number, workspace?: { ownerId: string; expiresAt: Date },
) {
  const month = new Date().toISOString().slice(0, 7);
  const keys = [`parse:{spreadsheet}:month:${month}`];
  if (workspace) keys.push(spreadsheetWorkspaceKey(workspace.ownerId));
  const result = await redis.eval(
    `local incoming = tonumber(ARGV[1])
     if tonumber(redis.call('GET', KEYS[1]) or '0') + incoming > tonumber(ARGV[2]) then return 1 end
     if KEYS[2] then
       if tonumber(redis.call('GET', KEYS[2]) or '0') + incoming > tonumber(ARGV[3]) then return 2 end
       redis.call('INCRBY', KEYS[2], incoming)
       redis.call('EXPIREAT', KEYS[2], tonumber(ARGV[4]))
     end
     redis.call('INCRBY', KEYS[1], incoming)
     redis.call('EXPIRE', KEYS[1], 2764800)
     return 0`,
    keys, [credits, monthlyCredits, SPREADSHEET_WORKSPACE_CREDITS, workspace ? Math.ceil(workspace.expiresAt.getTime() / 1000) : 0],
  ).catch(() => null);
  if (result === 2) throw new WorkspaceError('This workspace has reached its 5-credit spreadsheet limit. Use the standard importer.', 429);
  if (result === 1) throw new WorkspaceError('LlamaParse spreadsheet imports have reached the monthly limit. Use the standard importer.', 429);
  if (result !== 0) throw new WorkspaceError('Could not check the LlamaParse allowance. Use the standard importer or try again.', 503);
}

export function clearWorkspaceSpreadsheetBudget(ownerId: string) {
  return redis.del(spreadsheetWorkspaceKey(ownerId));
}
