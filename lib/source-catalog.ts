import { redis, SOURCES_KEY } from '@/lib/redis';
import type { SourceEntry } from '@/lib/types';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';

export const sourceSheetsKey = (id: string) => `sources:sheets:${id}`;

export async function listPlatformSources() {
  return (await redis.get<SourceEntry[]>(SOURCES_KEY)) ?? [];
}

export async function readPlatformSource(id: string) {
  // A concurrent removal can retire this source after the list was read.
  return (await redis.get<WorkspaceSheet[]>(sourceSheetsKey(id))) ?? [];
}
