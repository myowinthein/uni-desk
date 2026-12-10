import { workspacePool, type WorkspaceQuery } from './db';

type AnalyticsSchema = { available: boolean; gemini: boolean };
let cached: { expiresAt: number; value: Promise<AnalyticsSchema> } | undefined;

// Recording is optional during deployment. Older databases can still serve the dashboard and chat.
export function workspaceAnalyticsSchema(db: WorkspaceQuery = workspacePool()) {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = db.query<AnalyticsSchema>(
    `SELECT to_regclass('workspace_gemini_usage') IS NOT NULL AS available,
       COALESCE(has_table_privilege(to_regclass('workspace_gemini_usage'), 'SELECT')
         AND has_table_privilege(to_regclass('workspace_gemini_usage'), 'INSERT'), false) AS gemini`,
  ).then(({ rows: [schema] }) => schema).catch(error => {
    if (cached?.value === value) cached = undefined;
    throw error;
  });
  cached = { expiresAt: Date.now() + 30_000, value };
  return value;
}
