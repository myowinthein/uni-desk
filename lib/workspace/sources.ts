import { createHash, randomUUID } from 'node:crypto';
import { workspacePool, workspaceTransaction, type WorkspaceQuery } from './db';
import { workspaceInstitutionQuery, workspaceSearchQuery } from './institutions';
import type { PriorQuestion } from '@/lib/education-query';
import { formatWorkspaceRow, isInstitutionColumn } from './spreadsheet';
import { withSourceStarterQuestions } from './starter-questions';
import { WORKSPACE_MAX_SOURCES, type WorkspaceSheet, type WorkspaceSource } from './contracts';
import { WorkspaceError } from './error';
import { VectorServiceError, workspaceVectorIndex, workspaceVectorNamespace } from './vector-index.mjs';

type Evidence = { id: string; title: string; excerpt: string; institution: string | null; page: boolean; sourceUrl?: string };
const website = "s.sheets->0->'website'";
const pdfSource = `(${website} IS NULL AND lower(right(s.filename, 4)) = '.pdf')`;
const sourceTitle = `COALESCE(${website}->>'title', s.filename)`;

function institutionKey(name: string) {
  return createHash('sha256').update(name.toLowerCase()).digest('hex');
}

// Use the stored spreadsheet so existing uploads with an Institution column work
// without changing the database or reindexing their rows.
const institutionRows = `
  SELECT sheet->>'name' AS sheet, data.line + 1 AS row_number,
    regexp_replace(data.cells->>(header.position - 1)::int, '^[[:space:]]+|[[:space:]]+$', '', 'g') AS institution
  FROM (
    SELECT sheet, count(*) OVER (PARTITION BY sheet->>'name') AS matching_sheets
    FROM jsonb_array_elements(s.sheets) AS source(sheet)
  ) AS source
  CROSS JOIN LATERAL jsonb_array_elements_text(sheet->'headers') WITH ORDINALITY AS header(name, position)
  CROSS JOIN LATERAL jsonb_array_elements(sheet->'rows') WITH ORDINALITY AS data(cells, line)
  WHERE matching_sheets = 1 AND lower(regexp_replace(header.name, '^[[:space:]]+|[[:space:]]+$', '', 'g')) = 'institution'
`;

export async function listWorkspaceSources(workspaceId: string) {
  const { rows } = await workspacePool().query<WorkspaceSource>(
    `SELECT id, ${sourceTitle} AS filename, row_count AS "rowCount", created_at AS "createdAt",
       s.inherited, ${website} AS website,
       CASE WHEN ${pdfSource} THEN jsonb_array_length(s.sheets) END AS "pageCount",
       ARRAY(SELECT min(institution) AS name FROM (${institutionRows}) labels
         WHERE institution <> '' GROUP BY lower(institution) ORDER BY name) AS institutions
     FROM workspace_source s WHERE workspace_id = $1 ORDER BY created_at DESC`,
    [workspaceId],
  );
  return rows;
}

export async function listWorkspaceWebsiteSources(workspaceId: string) {
  const { rows } = await workspacePool().query<Pick<WorkspaceSource, 'id' | 'inherited' | 'website'>>(
    `SELECT id, inherited, ${website} AS website FROM workspace_source s WHERE workspace_id = $1`, [workspaceId],
  );
  return rows;
}

export async function updateWorkspaceWebsiteDate(client: WorkspaceQuery, workspaceId: string, sourceId: string, previousDate: string, fetchedAt: string) {
  const { rows: [source] } = await client.query<Omit<WorkspaceSource, 'institutions'>>(
    `UPDATE workspace_source s
     SET sheets = jsonb_set(s.sheets, '{0,website,fetchedAt}', to_jsonb($4::text))
     WHERE s.workspace_id = $1 AND s.id = $2 AND NOT s.inherited AND ${website}->>'fetchedAt' = $3
     RETURNING s.id, ${sourceTitle} AS filename, s.row_count AS "rowCount", s.created_at AS "createdAt", s.inherited, ${website} AS website`,
    [workspaceId, sourceId, previousDate, fetchedAt],
  );
  if (!source) throw new WorkspaceError('This source changed. Check for updates again.', 409);
  return { ...source, institutions: source.website?.institution ? [source.website.institution] : [] };
}

export async function addWorkspaceWebsiteAliases(client: WorkspaceQuery, workspaceId: string, sourceId: string, url: string, aliases: string[]) {
  await client.query(
    `UPDATE workspace_source s
     SET sheets = jsonb_set(s.sheets, '{0,website,aliases}', (
       SELECT jsonb_agg(DISTINCT address)
       FROM jsonb_array_elements(COALESCE(${website}->'aliases', '[]'::jsonb) || $4::jsonb) AS urls(address)
     ))
     WHERE s.workspace_id = $1 AND s.id = $2 AND ${website}->>'url' = $3`,
    [workspaceId, sourceId, url, JSON.stringify(aliases)],
  );
}

function workspaceVector(workspaceId: string) {
  return workspaceVectorIndex()?.namespace(workspaceVectorNamespace(workspaceId));
}

function workspaceVectorRecord(sourceId: string, { id, excerpt, institution }: Pick<Evidence, 'id' | 'excerpt' | 'institution'>) {
  return {
    id, data: excerpt.slice(0, 800),
    metadata: institution ? { sourceId, institution: institutionKey(institution) } : { sourceId },
  };
}

export async function indexCurrentWorkspaceRows(client: WorkspaceQuery, workspaceId: string, sourceId: string, ids: string[]) {
  const source = await client.query(
    'SELECT id FROM workspace_source WHERE workspace_id = $1 AND id = $2 FOR SHARE', [workspaceId, sourceId],
  );
  if (!source.rowCount) return;
  const { rows } = await client.query<{ id: string; excerpt: string; institution: string | null }>(
    `WITH labels AS (
       SELECT label.sheet, label.row_number, min(label.institution) AS institution
         FROM workspace_source s CROSS JOIN LATERAL (${institutionRows}) label
         WHERE s.workspace_id = $1 AND s.id = $2 GROUP BY label.sheet, label.row_number HAVING count(*) = 1
     )
     SELECT r.id, r.excerpt, labels.institution FROM workspace_source_row r
       LEFT JOIN labels ON (labels.sheet, labels.row_number) = (r.sheet, r.row_number)
       WHERE r.workspace_id = $1 AND r.source_id = $2 AND r.id = ANY($3::uuid[])`, [workspaceId, sourceId, ids],
  );
  if (!rows.length) return;
  const vector = workspaceVectorIndex(2500)?.namespace(workspaceVectorNamespace(workspaceId));
  if (!vector) throw new VectorServiceError('configuration');
  await vector.upsert(rows.map(row => workspaceVectorRecord(sourceId, row)));
}

function sourceRows(sheets: WorkspaceSheet[]) {
  return sheets.flatMap((sheet) => {
    const column = sheet.headers.findIndex(isInstitutionColumn);
    return sheet.rows.map((cells, index) => ({
      id: randomUUID(), sheet: sheet.name, row_number: index + 2,
      excerpt: formatWorkspaceRow(sheet.headers, cells),
      institution: cells[column]?.trim() ?? '',
    }));
  });
}

async function insertSourceRows(client: WorkspaceQuery, workspaceId: string, sourceId: string, rows: ReturnType<typeof sourceRows>) {
  await client.query(
    `INSERT INTO workspace_source_row (id, workspace_id, source_id, sheet, row_number, excerpt)
     SELECT line.id::uuid, $1, $2, line.sheet, line.row_number, line.excerpt
     FROM jsonb_to_recordset($3) AS line(id text, sheet text, row_number integer, excerpt text)`,
    [workspaceId, sourceId, JSON.stringify(rows)],
  );
}

export async function storeWorkspaceSource(client: WorkspaceQuery, workspaceId: string, filename: string, sheets: WorkspaceSheet[], inherited = false) {
  const sourceId = randomUUID();
  const rows = sourceRows(sheets);
  const { rows: [source] } = await client.query<Omit<WorkspaceSource, 'institutions'>>(
    `INSERT INTO workspace_source (id, workspace_id, filename, sheets, row_count, inherited)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, filename, row_count AS "rowCount", created_at AS "createdAt", inherited`,
    [sourceId, workspaceId, sheets[0]?.website?.url ?? filename, JSON.stringify(withSourceStarterQuestions(filename, sheets)), rows.length, inherited],
  );
  await insertSourceRows(client, workspaceId, sourceId, rows);
  const institutions = new Map<string, string>();
  for (const { institution } of rows) {
    if (institution) institutions.set(institution.toLowerCase(), institution);
  }
  return { source: { ...source, filename, institutions: [...institutions.values()].sort() }, rows };
}

export async function saveWorkspaceWebsite(client: WorkspaceQuery, workspaceId: string, filename: string, sheets: WorkspaceSheet[], refresh?: { id: string; fetchedAt: string }) {
  const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [workspaceId]);
  if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
  const { rows: existing } = await client.query<Pick<WorkspaceSource, 'id' | 'createdAt' | 'inherited' | 'website'>>(
    `SELECT id, created_at AS "createdAt", inherited, ${website} AS website FROM workspace_source s WHERE workspace_id = $1 FOR UPDATE`, [workspaceId],
  );
  const metadata = sheets[0].website;
  const url = metadata?.url;
  if (existing.some(source => source.id !== refresh?.id && source.website?.url === url)) {
    throw new WorkspaceError('This website page is already saved.', 409);
  }
  if (!refresh) {
    if (existing.filter(source => !source.inherited).length >= WORKSPACE_MAX_SOURCES) {
      throw new WorkspaceError('This workspace already has five custom sources.', 409);
    }
    const saved = await storeWorkspaceSource(client, workspaceId, filename, sheets);
    return { source: { ...saved.source, website: metadata }, rows: saved.rows, retired: [] as string[] };
  }
  const source = existing.find(entry => entry.id === refresh.id);
  if (!source || source.inherited || source.website?.fetchedAt !== refresh.fetchedAt || source.website?.url !== url) {
    throw new WorkspaceError('This source changed. Fetch a fresh preview before replacing it.', 409);
  }
  const rows = sourceRows(sheets);
  const { rows: retired } = await client.query<{ id: string }>(
    'DELETE FROM workspace_source_row WHERE workspace_id = $1 AND source_id = $2 RETURNING id', [workspaceId, source.id],
  );
  await client.query(
    'UPDATE workspace_source SET sheets = $3, row_count = $4 WHERE workspace_id = $1 AND id = $2',
    [workspaceId, source.id, JSON.stringify(withSourceStarterQuestions(filename, sheets)), rows.length],
  );
  await insertSourceRows(client, workspaceId, source.id, rows);
  return {
    source: { ...source, filename, website: metadata, rowCount: rows.length, institutions: metadata?.institution ? [metadata.institution] : [] },
    rows,
    retired: retired.map(row => row.id),
  };
}

export async function retireWorkspaceWebsiteVectors(workspaceId: string, ids: string[]) {
  if (!ids.length) return;
  try { await workspaceVector(workspaceId)?.delete(ids); }
  catch { console.warn('Could not remove superseded workspace website vectors.'); }
}

export async function indexWorkspaceSource(workspaceId: string, sourceId: string, rows: { id: string; excerpt: string; institution: string }[]) {
  try {
    const vector = workspaceVector(workspaceId);
    if (!vector) return;
    await workspaceTransaction(async (client) => {
      // Account deletion holds an exclusive lock until its namespace and SQL rows are gone.
      const owner = await client.query(
        `SELECT 1 FROM workspace_auth_user u WHERE u.id = $1
         AND EXISTS (SELECT 1 FROM workspace_activity WHERE workspace_id = u.id AND kind = 'upload')
         FOR KEY SHARE`,
        [workspaceId],
      );
      if (!owner.rowCount) return;
      const readExistingRows = async () => {
        const result = await client.query<{ id: string }>(
          'SELECT id FROM workspace_source_row WHERE workspace_id = $1 AND source_id = $2 AND id = ANY($3::uuid[])',
          [workspaceId, sourceId, rows.map(row => row.id)],
        );
        return new Set(result.rows.map(row => row.id));
      };
      const existing = await readExistingRows();
      const entries = rows.filter(row => existing.has(row.id));
      if (!entries.length) return;
      for (let index = 0; index < entries.length; index += 100) {
        await vector.upsert(entries.slice(index, index + 100).map(row => workspaceVectorRecord(sourceId, row)));
      }
      // Removal or a website refresh can replace these rows during indexing.
      const remaining = await readExistingRows();
      const retired = entries.filter(row => !remaining.has(row.id)).map(row => row.id);
      if (retired.length) await vector.delete(retired);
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

async function vectorMatches(workspaceId: string, question: string, institution?: string) {
  try {
    const result = await workspaceVector(workspaceId)?.query({
      data: question, topK: 6,
      ...(institution ? { filter: `institution = '${institutionKey(institution)}'` } : {}),
    });
    return { ids: result?.filter(({ score }) => score >= 0.4).map(({ id }) => String(id)) ?? [], unavailable: false };
  } catch (error) {
    const missing = error instanceof VectorServiceError && error.issue === 'missing';
    if (!missing) console.warn('Workspace source search fell back to keywords', { issue: error instanceof VectorServiceError ? error.issue : 'unknown' });
    return { ids: [], unavailable: !missing };
  }
}

export async function searchWorkspaceRows(workspaceId: string, question: string, prior: readonly PriorQuestion[] = [], discovery = false) {
  const pool = workspacePool();
  const { rows: catalog } = await pool.query<{ institution: string }>(
    `SELECT DISTINCT ON (lower(institution)) institution
       FROM workspace_source s CROSS JOIN LATERAL (${institutionRows}) labels
       WHERE s.workspace_id = $1 AND institution <> ''
       ORDER BY lower(institution), institution`,
    [workspaceId],
  );
  const names = catalog.map(({ institution }) => institution);
  const conversationQuery = discovery ? [question, ...prior.filter(turn => turn.role === 'guest').slice(-2).map(turn => turn.text)].join('\n') : question;
  const researchTerms = discovery ? discoveryResearchTerms(conversationQuery) : '';
  const { institutions, keywords, query, followUp, needsClarification } = workspaceSearchQuery(
    researchTerms ? `${conversationQuery}\n${researchTerms}` : conversationQuery, names, prior,
  );
  const current = discovery ? workspaceInstitutionQuery(question, names).institutions : [];
  const selected = current.length ? current : institutions;
  const scoped = selected.slice(0, 5);
  const omittedInstitutions = selected.slice(scoped.length);
  if (needsClarification) return { rows: [], institutions: scoped, omittedInstitutions, needsClarification };
  const matches = scoped.length && keywords ? await Promise.all(scoped.map(name => vectorMatches(workspaceId, keywords, name)))
    : scoped.length ? [] : [await vectorMatches(workspaceId, query)];
  const vectorIds = matches.flatMap(match => match.ids);

  const { rows } = await pool.query<Evidence>(
    `WITH row_labels AS (
      SELECT s.id AS source_id, label.sheet, label.row_number, min(label.institution) AS institution
      FROM workspace_source s CROSS JOIN LATERAL (${institutionRows}) label
      WHERE s.workspace_id = $1 AND label.institution <> ''
      GROUP BY s.id, label.sheet, label.row_number
      HAVING count(*) = 1
    ), candidates AS (
      SELECT r.id, concat_ws(' · ', labels.institution, ${sourceTitle}, nullif(r.sheet, ''),
        CASE WHEN ${website} IS NULL AND NOT (${pdfSource}) THEN 'Row ' || r.row_number END) AS title,
        left(r.excerpt, 1200) AS excerpt, labels.institution, (${pdfSource}) AS page,
        ${website}->>'url' AS "sourceUrl",
        rank.matches, array_position($3::text[], r.id::text) AS vector_rank, r.row_number
      FROM workspace_source_row r
      JOIN workspace_source s ON (s.workspace_id, s.id) = (r.workspace_id, r.source_id)
      LEFT JOIN row_labels labels ON (labels.source_id, labels.sheet, labels.row_number) = (r.source_id, r.sheet, r.row_number)
      CROSS JOIN LATERAL (
        SELECT count(*) AS matches
        FROM unnest(tsvector_to_array(to_tsvector('simple', $2::text))) AS q(word)
        WHERE length(q.word) >= 3 AND q.word = ANY (tsvector_to_array(r.search))
      ) AS rank
      WHERE r.workspace_id = $1
        AND (cardinality($4::text[]) = 0 OR lower(labels.institution) = ANY($4))
        AND (r.id::text = ANY($3::text[]) OR rank.matches > 0 OR (cardinality($4::text[]) > 0 AND $2 = ''))
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY CASE WHEN cardinality($4::text[]) > 0 THEN lower(institution) END
        ORDER BY matches DESC, vector_rank, row_number, id) AS position
      FROM candidates
    )
    SELECT id, title, excerpt, institution, page, "sourceUrl" FROM ranked
    ORDER BY position, matches DESC, vector_rank, row_number, id
    LIMIT $5`,
    [workspaceId, scoped.length ? keywords : query, vectorIds, scoped.map((name) => name.toLowerCase()), discovery ? 12 : 6],
  );
  return { rows, institutions: scoped, omittedInstitutions, followUp, vectorLimited: matches.some(match => match.unavailable) };
}

function discoveryResearchTerms(text: string) {
  return [
    /\b(?:maths|numbers|patterns|datasets?)\b/i.test(text) ? 'mathematics economics' : '',
    /\b(?:software|coding|puzzles)\b/i.test(text) ? 'computer science' : '',
    /\b(?:business(?:es)?|finance|decisions)\b/i.test(text) ? 'economics psychology' : '',
    /\b(?:drawing|creative|sketching)\b/i.test(text) ? 'design' : '',
    /\b(?:work experience|placement)\b/i.test(text) ? 'placement' : '',
  ].filter(Boolean).join(' ');
}
