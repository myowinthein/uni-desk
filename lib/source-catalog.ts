import { redis, SOURCES_KEY } from '@/lib/redis';
import type { SourceEntry } from '@/lib/types';
import type { WebsiteSource } from '@/lib/website-source';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';

export const sourceSheetsKey = (id: string) => `sources:sheets:${id}`;

export async function listPlatformSources() {
  return (await redis.get<SourceEntry[]>(SOURCES_KEY)) ?? [];
}

export async function readPlatformSource(id: string, website?: WebsiteSource) {
  // A concurrent removal can retire this source after the list was read.
  const sheets = (await redis.get<WorkspaceSheet[]>(sourceSheetsKey(id))) ?? [];
  const first = sheets[0];
  if (website && first?.website) {
    return [{ ...first, website }, ...sheets.slice(1)];
  }
  return sheets;
}
