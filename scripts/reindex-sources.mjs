/**
 * Reindexes all .xlsx files in sources/ directly via Upstash REST APIs.
 * Run with: node --env-file=.env.local scripts/reindex-sources.mjs
 */

import XLSX from 'xlsx';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';

const REDIS_URL   = process.env.KV_REST_API_URL   || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN  || process.env.UPSTASH_REDIS_REST_TOKEN;
const VECTOR_URL  = process.env.UPSTASH_VECTOR_REST_URL;
const VECTOR_TOKEN= process.env.UPSTASH_VECTOR_REST_TOKEN;
const SOURCES_KEY = 'sources:list';
const UPSERT_BATCH  = 10;
const UPSERT_DELAY  = 200;  // ms between batches

if (!REDIS_URL || !REDIS_TOKEN || !VECTOR_URL || !VECTOR_TOKEN) {
  console.error('Missing env vars. Run with: node --env-file=.env.local scripts/reindex-sources.mjs');
  process.exit(1);
}

// Import the app's own chunker so reindexed sources produce identical chunk
// text to sources uploaded through the admin UI (this also constructs a
// vectorIndex client as a side effect, which is unused here but harmless).
const { chunkCsv } = await import('../lib/vector.ts');

// Share workbook conversion with admin uploads so both paths produce identical CSV.
const { xlsxToCSV } = await import('../lib/xlsx-utils.ts');

function countDataRows(csv) {
  if (csv.startsWith('# Sheet:') || csv.includes('\n# Sheet:')) {
    return csv.split(/(?=^# Sheet: )/m).filter((s) => s.trim()).reduce((sum, section) => {
      const lines = section.split('\n').filter((l) => l.trim());
      return sum + Math.max(0, lines.length - 2);
    }, 0);
  }
  const lines = csv.split('\n').filter((l) => l.trim());
  return Math.max(0, lines.length - 1);
}

// ── Upstash REST helpers ──────────────────────────────────────────────────────

async function redisGet(key) {
  const res  = await fetch(`${REDIS_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
  });
  if (!res.ok) throw new Error(`Redis GET failed: ${await res.text()}`);
  const json = await res.json();
  return json.result ? JSON.parse(json.result) : null;
}

async function redisSet(key, value) {
  // Use pipeline so the value string is safely embedded in JSON without double-encoding.
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['SET', key, JSON.stringify(value)]]),
  });
  if (!res.ok) throw new Error(`Redis SET failed: ${await res.text()}`);
}

async function vectorDelete(ids) {
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000);
    const res = await fetch(`${VECTOR_URL}/delete`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${VECTOR_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    if (!res.ok) throw new Error(`Vector delete failed: ${await res.text()}`);
  }
}

async function vectorUpsertData(items) {
  for (let i = 0; i < items.length; i += UPSERT_BATCH) {
    const batch = items.slice(i, i + UPSERT_BATCH);
    let lastErr;
    for (let attempt = 1; attempt <= 6; attempt++) {
      const res = await fetch(`${VECTOR_URL}/upsert-data`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${VECTOR_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
      });
      if (res.ok) { lastErr = null; break; }
      lastErr = await res.text();
      if (attempt < 6) await new Promise((r) => setTimeout(r, attempt * 3000));
    }
    if (lastErr) throw new Error(`Vector upsert failed after retries: ${lastErr}`);
    process.stdout.write('.');
    if (UPSERT_DELAY > 0) await new Promise((r) => setTimeout(r, UPSERT_DELAY));
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('Reading existing sources from Redis…');
  const existing = (await redisGet(SOURCES_KEY)) ?? [];

  for (const src of existing) {
    process.stdout.write(`  Deleting ${src.chunkCount} chunks for "${src.filename}"… `);
    const ids = Array.from({ length: src.chunkCount }, (_, i) => `${src.id}_chunk_${i}`);
    await vectorDelete(ids);
    console.log('done');
  }

  const files = readdirSync('sources').filter((f) => f.endsWith('.xlsx')).sort();
  const newSources = [];

  for (const file of files) {
    console.log(`\nProcessing: ${file}`);
    const wb  = XLSX.readFile(join('sources', file), { cellDates: true });
    const csv = xlsxToCSV(XLSX, wb);

    if (!csv.trim()) { console.log('  No usable data — skipping.'); continue; }

    const rowCount = countDataRows(csv);
    const chunks   = chunkCsv(csv, file);
    const id       = randomUUID();

    // Report per-sheet breakdown
    const sectionNames = csv.split(/(?=^# Sheet: )/m)
      .filter((s) => s.trim())
      .map((s) => {
        const firstLine = s.split('\n')[0];
        const name = firstLine.replace(/^# Sheet: /, '').trim();
        const dataLines = s.split('\n').filter((l) => l.trim()).length - 2;
        return `${name} (${dataLines})`;
      });
    console.log(`  Sheets: ${sectionNames.join(', ')}`);
    console.log(`  Total rows: ${rowCount} | chunks: ${chunks.length}`);
    process.stdout.write('  Uploading');

    await vectorUpsertData(
      chunks.map((text, i) => ({
        id: `${id}_chunk_${i}`,
        data: text,
        metadata: { sourceId: id, chunkIndex: i, text },
      }))
    );
    console.log(' done');

    newSources.push({ id, filename: file, rowCount, uploadedAt: new Date().toISOString(), chunkCount: chunks.length });
  }

  console.log('\nSaving sources list to Redis…');
  await redisSet(SOURCES_KEY, newSources);

  console.log('\n✅ Done!\n');
  console.log('File'.padEnd(50) + 'Rows'.padStart(8) + 'Chunks'.padStart(8));
  console.log('─'.repeat(66));
  for (const s of newSources) {
    console.log(s.filename.padEnd(50) + String(s.rowCount).padStart(8) + String(s.chunkCount).padStart(8));
  }
}

main().catch((err) => { console.error('\n❌', err.message); process.exit(1); });
