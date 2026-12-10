import type { WorkspaceQuery } from './db';
import { listPlatformSources, readPlatformSource } from '@/lib/source-catalog';
import { storeWorkspaceSource } from './sources';

export async function readWorkspaceStarterSources() {
  const catalog = await listPlatformSources();
  // Inherit catalog entries with canonical sheets. Older vector-only entries remain available in the catalog.
  return Promise.all(catalog.filter(source => source.parsed && source.enabled !== false).map(async source => ({
    filename: source.filename,
    sheets: await readPlatformSource(source.id, source.website),
  })));
}

export async function storeWorkspaceStarterSources(
  client: WorkspaceQuery,
  workspaceId: string,
  sources: Awaited<ReturnType<typeof readWorkspaceStarterSources>>,
) {
  for (const { filename, sheets } of sources) {
    if (sheets.some(sheet => sheet.rows.length)) await storeWorkspaceSource(client, workspaceId, filename, sheets, true);
  }
}
