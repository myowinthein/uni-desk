import { rename, writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { instance } from '@viz-js/viz';
import { applyMigrations, readMigrations } from './db-migrations.mjs';

const columnQuery = `
  SELECT ns.nspname AS schema, tbl.relname AS table_name, attr.attname AS column_name,
    format_type(attr.atttypid, attr.atttypmod) AS type,
    EXISTS (
      SELECT 1 FROM pg_constraint key
      WHERE key.conrelid = tbl.oid AND key.contype = 'p' AND attr.attnum = ANY(key.conkey)
    ) AS primary_key,
    EXISTS (
      SELECT 1 FROM pg_constraint key
      WHERE key.conrelid = tbl.oid AND key.contype = 'f' AND attr.attnum = ANY(key.conkey)
    ) AS foreign_key
  FROM pg_class tbl
  JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
  JOIN pg_attribute attr ON attr.attrelid = tbl.oid AND attr.attnum > 0 AND NOT attr.attisdropped
  WHERE tbl.relkind IN ('r', 'p') AND ns.nspname !~ '^pg_' AND ns.nspname <> 'information_schema'
    AND (ns.nspname, tbl.relname) <> ('public', 'uni_desk_migrations')
  ORDER BY ns.nspname, tbl.relname, attr.attnum
`;

const foreignKeyQuery = `
  SELECT child_ns.nspname AS child_schema, child.relname AS child_table,
    parent_ns.nspname AS parent_schema, parent.relname AS parent_table,
    pg_get_constraintdef(fk.oid) AS definition,
    CASE WHEN fk.confmatchtype = 'f' THEN bool_or(attr.attnotnull)
      ELSE bool_and(attr.attnotnull) END AS parent_required,
    EXISTS (
      SELECT 1 FROM pg_index idx
      WHERE idx.indrelid = child.oid AND idx.indisunique AND idx.indisvalid
        AND idx.indpred IS NULL AND idx.indexprs IS NULL
        AND fk.conkey @> ARRAY(
          SELECT col FROM unnest(idx.indkey::smallint[]) WITH ORDINALITY AS cols(col, position)
          WHERE position <= idx.indnkeyatts
        )
    ) AS child_unique
  FROM pg_constraint fk
  JOIN pg_class child ON child.oid = fk.conrelid
  JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
  JOIN pg_class parent ON parent.oid = fk.confrelid
  JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
  JOIN pg_attribute attr ON attr.attrelid = child.oid AND attr.attnum = ANY(fk.conkey)
  WHERE fk.contype = 'f'
  GROUP BY fk.oid, child.oid, child_ns.nspname, parent.relname, parent_ns.nspname
  ORDER BY child_ns.nspname, child.relname, fk.conname
`;

const colors = {
  surface: ['#fffefb', '#20273d'], header: ['#f3ede0', '#2b344e'], border: ['#cbbfa6', '#65708c'],
  ink: ['#1d2340', '#f3eee3'], subdued: ['#5a6277', '#b0b6c8'],
};

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = value => value.replace(/[&<>"]/g, char => entities[char]);
const tableKey = (schema, name) => JSON.stringify([schema, name]);
const tableLabel = (schema, name) => schema === 'public' ? name : `${schema}.${name}`;

const legendWidth = 152;
const legendHeight = 114;
const graphPadding = 9;
const legendGap = 12;

function legend(x) {
  return `<g id="schema-legend" transform="translate(${x} ${graphPadding})"
    fill="${colors.ink[0]}" font-family="Helvetica, Arial, sans-serif" font-size="11">
    <rect width="${legendWidth}" height="${legendHeight}" rx="5" fill="${colors.surface[0]}" stroke="${colors.border[0]}" />
    <text x="10" y="18" font-size="12" font-weight="bold">ERD notation</text>
    <text x="10" y="36" font-weight="bold">PK</text><text x="39" y="36">Primary key</text>
    <text x="10" y="53" font-weight="bold">FK</text><text x="39" y="53">Foreign key</text>
    <g fill="none" stroke="${colors.subdued[0]}" stroke-width="1.25">
      <circle cx="17" cy="66" r="3.5" />
      <path d="M11 83h12m-6-4v8" />
      <path d="M11 100h13m-7 0 7-4m-7 4 7 4" />
    </g>
    <text x="39" y="70">Zero (optional)</text><text x="39" y="87">One</text><text x="39" y="104">Many</text>
  </g>`;
}

function topRightOccupied({ bb, objects = [], edges = [] }) {
  // Graphviz's drawing coordinates start at the bottom left. Include arrowheads and curve control points.
  const [, , right, top] = bb.split(',').map(Number);
  const left = right - legendWidth - legendGap;
  const bottom = top - legendHeight - legendGap;
  return [...objects, ...edges].some(({ _draw_ = [], _hdraw_ = [], _tdraw_ = [] }) =>
    [..._draw_, ..._hdraw_, ..._tdraw_].some(({ points, rect }) => {
      if (points) return points.some(([x]) => x >= left) && points.some(([, y]) => y >= bottom);
      return rect && rect[0] + rect[2] >= left && rect[1] + rect[3] >= bottom;
    }));
}

function diagram(columns, foreignKeys, graphviz) {
  const tables = new Map();
  for (const { schema, table_name: name, ...column } of columns) {
    const key = tableKey(schema, name);
    if (!tables.has(key)) tables.set(key, { id: `table${tables.size}`, label: tableLabel(schema, name), columns: [] });
    tables.get(key).columns.push(column);
  }

  const relationships = [];
  const edges = [];
  for (const key of foreignKeys) {
    const parent = tables.get(tableKey(key.parent_schema, key.parent_table));
    const child = tables.get(tableKey(key.child_schema, key.child_table));
    if (!parent || !child) continue;
    relationships.push(`${child.label}: ${key.definition}`);
    edges.push({
      tail: parent.id, head: child.id,
      attributes: { arrowtail: key.parent_required ? 'teetee' : 'teeodot', arrowhead: key.child_unique ? 'teeodot' : 'crowodot' },
    });
  }

  const nodes = [...tables.values()].map(table => ({
    name: table.id,
    attributes: { label: { html: `<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="6" COLOR="${colors.border[0]}" BGCOLOR="${colors.surface[0]}">
      <TR><TD COLSPAN="3" ALIGN="LEFT" BGCOLOR="${colors.header[0]}"><B>${escapeHtml(table.label)}</B></TD></TR>
      ${table.columns.map(column => `<TR>
        <TD ALIGN="LEFT"><FONT COLOR="${colors.subdued[0]}">${[column.primary_key && 'PK', column.foreign_key && 'FK'].filter(Boolean).join('/') || '&#160;'}</FONT></TD>
        <TD ALIGN="LEFT">${escapeHtml(column.column_name)}</TD>
        <TD ALIGN="LEFT"><FONT COLOR="${colors.subdued[0]}">${escapeHtml(column.type.replace('timestamp with time zone', 'timestamptz'))}</FONT></TD>
      </TR>`).join('')}
    </TABLE>` } },
  }));

  const result = graphviz.renderFormats({
    directed: true,
    graphAttributes: { rankdir: 'TB', bgcolor: 'transparent', nodesep: 0.25, ranksep: 0.65, pad: graphPadding / 72, pack: 16, packmode: 'array_lt1' },
    nodeAttributes: { shape: 'plain', fontname: 'Helvetica', fontsize: 11, fontcolor: colors.ink[0] },
    edgeAttributes: { dir: 'both', color: colors.subdued[0], arrowsize: 0.7 },
    nodes, edges,
  }, ['svg', 'json']);
  if (result.status !== 'success' || result.errors.some(error => error.level === 'error')) {
    throw new Error(`Could not render the database schema. ${result.errors.map(error => error.message).join(' ')}`);
  }

  const darkStyles = Object.values(colors).map(([light, dark]) =>
    `[fill="${light}"]{fill:${dark}}[stroke="${light}"]{stroke:${dark}}`).join('');
  const description = `Tables and foreign keys from the Uni Desk PostgreSQL migrations. PK means primary key and FK means foreign key. A circle means zero (optional), a bar means one, and a crow’s foot means many. ${relationships.join('. ')}.`;
  const svg = /<svg\b[^>]*\bviewBox="([\d.\s]+)"[^>]*>([\s\S]*)<\/svg>/.exec(result.output.svg);
  if (!svg) throw new Error('Could not read the rendered schema dimensions.');
  const [, viewBox, graph] = svg;
  const [, , graphWidth, graphHeight] = viewBox.trim().split(/\s+/).map(Number);
  const needsRoom = graphWidth < legendWidth + graphPadding * 2 || topRightOccupied(JSON.parse(result.output.json));
  const width = graphWidth + (needsRoom ? legendWidth + legendGap : 0);
  const height = Math.max(graphHeight, legendHeight + graphPadding * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}pt" height="${height}pt" viewBox="0 0 ${width} ${height}"
    role="img" aria-labelledby="schema-title" aria-describedby="schema-description">
    <title id="schema-title">Uni Desk database schema</title>
    <desc id="schema-description">${escapeHtml(description)}</desc>
    <style>@media (prefers-color-scheme: dark) {${darkStyles}}</style>
    ${legend(width - legendWidth - graphPadding)}
    ${graph}
  </svg>\n`;
}

const migrations = await readMigrations();
const db = new PGlite();
try {
  await db.transaction(client => applyMigrations(client, { adopted: [], pending: migrations, hasHistory: false }));
  const { rows: columns } = await db.query(columnQuery);
  const { rows: foreignKeys } = await db.query(foreignKeyQuery);
  const svg = diagram(columns, foreignKeys, await instance());
  const output = new URL('../public/database-schema.svg', import.meta.url);
  const temporary = new URL(`database-schema.svg.${process.pid}.tmp`, output);
  await writeFile(temporary, svg);
  await rename(temporary, output);
  console.log(`Generated database schema from ${migrations.length} migrations.`);
} finally {
  await db.close();
}
