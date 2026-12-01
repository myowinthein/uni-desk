import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { workspacePool, workspaceTransaction } from './db';
import { formatWorkspaceRow } from './spreadsheet';
import type { WorkspaceSheet, WorkspaceSource } from './contracts';
import { workspaceVectorIndex, workspaceVectorNamespace } from './vector-index.mjs';

type Evidence = { id: string; title: string; excerpt: string };

function workspaceVector(workspaceId: string) {
  return workspaceVectorIndex()?.namespace(workspaceVectorNamespace(workspaceId));
}

export async function storeWorkspaceSource(client: PoolClient, workspaceId: string, filename: string, sheets: WorkspaceSheet[]) {
  const sourceId = randomUUID();
  const rows = sheets.flatMap((sheet) => sheet.rows.map((cells, index) => ({
    id: randomUUID(), sheet: sheet.name, row_number: index + 2, excerpt: formatWorkspaceRow(sheet.headers, cells),
  })));
  const { rows: [source] } = await client.query<WorkspaceSource>(
    `INSERT INTO workspace_source (id, workspace_id, filename, sheets, row_count)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, filename, row_count AS "rowCount", created_at AS "createdAt"`,
    [sourceId, workspaceId, filename, JSON.stringify(sheets), rows.length],
  );
  await client.query(
    `INSERT INTO workspace_source_row (id, workspace_id, source_id, sheet, row_number, excerpt)
     SELECT line.id::uuid, $1, $2, line.sheet, line.row_number, line.excerpt
     FROM jsonb_to_recordset($3) AS line(id text, sheet text, row_number integer, excerpt text)`,
    [workspaceId, sourceId, JSON.stringify(rows)],
  );
  return { source, rows };
}

export async function indexWorkspaceSource(workspaceId: string, sourceId: string, rows: { id: string; excerpt: string }[]) {
  try {
    const vector = workspaceVector(workspaceId);
    if (!vector) return;
    await workspaceTransaction(async (client) => {
      // Account deletion holds an exclusive lock until its namespace and SQL rows are gone.
      const owner = await client.query('SELECT 1 FROM workspace_auth_user WHERE id = $1 FOR KEY SHARE', [workspaceId]);
      if (!owner.rowCount) return;
      for (let index = 0; index < rows.length; index += 100) {
        await vector.upsert(rows.slice(index, index + 100).map(({ id, excerpt }) => ({
          id, data: excerpt.slice(0, 800), metadata: { sourceId },
        })));
      }
      // A concurrent source removal can still commit during indexing.
      const exists = await client.query('SELECT 1 FROM workspace_source WHERE workspace_id = $1 AND id = $2', [workspaceId, sourceId]);
      if (!exists.rowCount) await vector.delete({ filter: `sourceId = '${sourceId}'` });
    });
  } catch {
    // The stored rows remain searchable when the embedding service is unavailable.
  }
}

export async function removeWorkspaceVectors(workspaceId: string, sourceId: string) {
  try {
    await workspaceVector(workspaceId)?.delete({ filter: `sourceId = '${sourceId}'` });
  } catch {
    // Vector results are always joined against surviving workspace rows.
  }
}

const rowEvidence = `
  SELECT r.id, (s.filename || CASE WHEN r.sheet <> '' THEN ' · ' || r.sheet ELSE '' END
    || ' · Row ' || r.row_number) AS title, left(r.excerpt, 1200) AS excerpt
  FROM workspace_source_row r
  JOIN workspace_source s ON (s.workspace_id, s.id) = (r.workspace_id, r.source_id)
`;

async function vectorMatches(workspaceId: string, question: string) {
  try {
    const result = await workspaceVector(workspaceId)?.query({ data: question, topK: 6 });
    return result?.filter(({ score }) => score >= 0.4).map(({ id }) => String(id)) ?? [];
  } catch {
    return [];
  }
}

export async function searchWorkspaceRows(workspaceId: string, question: string) {
  const vectorIds = await vectorMatches(workspaceId, question);
  const { rows } = await workspacePool().query<Evidence>(
    `${rowEvidence}
    CROSS JOIN LATERAL (
      SELECT count(*) AS matches
      FROM unnest(tsvector_to_array(to_tsvector('simple', $2::text))) AS q(word)
      WHERE length(q.word) >= 3 AND q.word = ANY (tsvector_to_array(r.search))
    ) AS rank
    WHERE r.workspace_id = $1 AND (r.id::text = ANY($3::text[]) OR rank.matches > 0)
    ORDER BY rank.matches DESC, array_position($3::text[], r.id::text), r.row_number, r.id
    LIMIT 6`,
    [workspaceId, question, vectorIds],
  );
  return rows;
}
