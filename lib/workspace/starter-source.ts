import type { WorkspaceQuery } from './db';
import { listPlatformSources, readPlatformSource } from '@/lib/source-catalog';
import type { WorkspaceSheet } from './contracts';
import { storeWorkspaceSource } from './sources';
import { sourceStarterQuestions, withSourceStarterQuestions, workspaceStarterQuestions } from './starter-questions';

export async function readWorkspaceStarterSources() {
  const catalog = await listPlatformSources();
  // Inherit catalog entries with canonical sheets. Older vector-only entries remain available in the catalog.
  return Promise.all(catalog.filter(source => source.parsed && !source.removing).map(async source => ({
    filename: source.filename,
    sheets: withSourceStarterQuestions(source.filename, await readPlatformSource(source.id, source.website)),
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

export async function readWorkspaceStarterQuestions(client: WorkspaceQuery, workspaceId: string) {
  const { rows } = await client.query<{ filename: string; questions: string[] | null; sheets: WorkspaceSheet[] | null }>(
    `SELECT filename, sheets #> '{0,starterQuestions}' AS questions,
        CASE WHEN sheets #> '{0,starterQuestions}' IS NULL THEN sheets END AS sheets
     FROM workspace_source WHERE workspace_id = $1 ORDER BY inherited, created_at DESC, filename, id`,
    [workspaceId],
  );
  return workspaceStarterQuestions(rows.map(({ filename, questions, sheets }) => questions ?? sourceStarterQuestions(filename, sheets ?? [])));
}
