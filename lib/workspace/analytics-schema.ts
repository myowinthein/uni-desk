import type { Pool, PoolClient } from 'pg';
import { workspacePool } from './db';

type AnalyticsSchema = { available: boolean; gemini: boolean };
let cached: { expiresAt: number; value: Promise<AnalyticsSchema> } | undefined;

// Recording is optional during deployment. Older databases can still serve the dashboard and chat.
export function workspaceAnalyticsSchema(db: Pick<Pool | PoolClient, 'query'> = workspacePool()) {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = db.query<AnalyticsSchema>(
    `SELECT to_regclass('workspace_gemini_usage') IS NOT NULL AS available,
       COALESCE(has_table_privilege(to_regclass('workspace_gemini_usage'), 'SELECT')
         AND has_table_privilege(to_regclass('workspace_gemini_usage'), 'INSERT'), false) AS gemini`,
  ).then(({ rows: [schema] }) => schema);
  cached = { expiresAt: Date.now() + 30_000, value };
  return value;
}
