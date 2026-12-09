import { randomUUID } from 'node:crypto';
import { redis, SOURCES_KEY } from '@/lib/redis';
import { listPlatformSources, sourceSheetsKey } from '@/lib/source-catalog';
import type { SourceEntry } from '@/lib/types';
import { chunkCsv, deleteSourceVectors, indexSource, indexSourceChunks } from '@/lib/vector';
import type { WebsiteSource } from '@/lib/website-source';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { WorkspaceError } from '@/lib/workspace/error';

async function changeCatalog(action: 'add' | 'toggle' | 'retire' | 'remove' | 'website' | 'website-date' | 'website-aliases', id: string, value: string, expected = '') {
  const outcome = await redis.eval(
    `local saved = redis.call('GET', KEYS[1])
     local entries = saved and cjson.decode(saved) or {}
     local action = ARGV[1]
     if action == 'website' then
       local next = cjson.decode(ARGV[3])
       local replace = ARGV[2] ~= ''
       local slot
       for i, entry in ipairs(entries) do
         if entry.id == ARGV[2] then
           if entry.removing or not entry.website or entry.website.fetchedAt ~= ARGV[4]
             or entry.website.url ~= next.website.url then return 4 end
           next.enabled = entry.enabled
           next.uploadedAt = entry.uploadedAt
           slot = i
         elseif entry.website and entry.website.url == next.website.url then return 5 end
       end
       if replace and not slot then return 4 end
       if slot then entries[slot] = next else table.insert(entries, next) end
       redis.call('SET', KEYS[1], cjson.encode(entries))
       return 1
     end
     for i, entry in ipairs(entries) do
       if action == 'add' and entry.filename == ARGV[2] then return 2 end
       if entry.id == ARGV[2] then
         if action == 'toggle' then
           if entry.removing then return 3 end
           entry.enabled = ARGV[3] == 'true'
         elseif action == 'retire' then
           entry.enabled = false
           entry.removing = true
         elseif action == 'remove' then
           table.remove(entries, i)
         elseif action == 'website-date' then
           if entry.removing or not entry.website or entry.website.fetchedAt ~= ARGV[4] then return 4 end
           entry.website.fetchedAt = ARGV[3]
         elseif action == 'website-aliases' then
           if entry.removing or not entry.website or entry.website.url ~= ARGV[4] then return 0 end
           local aliases = entry.website.aliases or {}
           local known = {}
           for _, alias in ipairs(aliases) do known[alias] = true end
           for _, alias in ipairs(cjson.decode(ARGV[3])) do
             if not known[alias] then
               table.insert(aliases, alias)
               known[alias] = true
             end
           end
           entry.website.aliases = aliases
         else return 2 end
         redis.call('SET', KEYS[1], #entries > 0 and cjson.encode(entries) or '[]')
         return 1
       end
     end
     if action ~= 'add' then return 0 end
     table.insert(entries, cjson.decode(ARGV[3]))
     redis.call('SET', KEYS[1], cjson.encode(entries))
     return 1`,
    [SOURCES_KEY], expected ? [action, id, value, expected] : [action, id, value],
  );
  if (outcome === 2) throw new WorkspaceError('A source with this filename already exists.', 409);
  if (outcome === 3) throw new WorkspaceError('Finish removing this source before changing its status.', 409);
  if (outcome === 4) throw new WorkspaceError('This source changed. Fetch a fresh preview before replacing it.', 409);
  if (outcome === 5) throw new WorkspaceError('This website page is already saved.', 409);
  if (outcome === 0 && action === 'website-aliases') return;
  if (outcome !== 1) throw new WorkspaceError('Source not found.', 404);
}

export async function updatePlatformWebsiteDate(id: string, previousDate: string, fetchedAt: string) {
  await changeCatalog('website-date', id, fetchedAt, previousDate);
}

export async function addPlatformWebsiteAliases(id: string, url: string, aliases: string[]) {
  await changeCatalog('website-aliases', id, JSON.stringify(aliases), url);
}

export async function savePlatformWebsite(filename: string, sheets: WorkspaceSheet[], website: WebsiteSource, previous?: SourceEntry) {
  const catalog = await listPlatformSources();
  if (!previous && catalog.some(entry => entry.website?.url === website.url)) {
    throw new WorkspaceError('This website page is already saved.', 409);
  }
  const id = randomUUID();
  const chunks = sheets.flatMap(sheet => sheet.rows.map(row => row.join(' · ')));
  const entry: SourceEntry = {
    id, filename, website, rowCount: chunks.length, chunkCount: chunks.length,
    uploadedAt: new Date().toISOString(), parsed: true, enabled: true,
  };
  try {
    await redis.set(sourceSheetsKey(id), sheets);
    await indexSourceChunks(id, chunks);
    await changeCatalog('website', previous?.id ?? '', JSON.stringify(entry), previous?.website?.fetchedAt);
  } catch (error) {
    const saved = await listPlatformSources().catch(() => null);
    if (!saved?.some(source => source.id === id)) {
      if (saved) await Promise.allSettled([redis.del(sourceSheetsKey(id)), deleteSourceVectors(id, chunks.length)]);
      throw error;
    }
  }
  if (previous) {
    const results = await Promise.allSettled([redis.del(sourceSheetsKey(previous.id)), deleteSourceVectors(previous.id, previous.chunkCount)]);
    if (results.some(result => result.status === 'rejected')) console.warn('Could not remove superseded website index data.');
  }
}

export async function savePlatformSource(filename: string, sheets: WorkspaceSheet[], pageCount?: number) {
  if ((await listPlatformSources()).some(source => source.filename === filename)) {
    throw new WorkspaceError('A source with this filename already exists.', 409);
  }
  const id = randomUUID();
  const pdfChunks = pageCount === undefined ? undefined : sheets.flatMap(({ name, rows }) => rows.map(([text]) => `${name}\n${text}`));
  const csv = pdfChunks ? '' : sheets.map(({ name, headers, rows }) => [
    ...(name || sheets.length > 1 ? [`# Sheet: ${(name || 'CSV').replace(/[\r\n]/g, ' ')}`] : []),
    ...[headers, ...rows].map(row => row.map(cell => `"${cell.replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`).join(',')),
  ].join('\n')).join('\n');
  const chunkCount = pdfChunks?.length ?? chunkCsv(csv, filename).length;
  const entry: SourceEntry = {
    id, filename, rowCount: sheets.reduce((total, { rows }) => total + rows.length, 0),
    uploadedAt: new Date().toISOString(), chunkCount, pageCount, parsed: true, enabled: true,
  };
  try {
    await redis.set(sourceSheetsKey(id), sheets);
    if (pdfChunks) await indexSourceChunks(id, pdfChunks);
    else await indexSource(id, filename, csv);
    await changeCatalog('add', filename, JSON.stringify(entry));
  } catch (error) {
    // Reconcile an uncertain catalog write before cleaning up the indexed rows.
    const saved = await listPlatformSources().catch(() => null);
    const committed = saved?.find(source => source.id === id);
    if (committed) return committed;
    if (saved) await Promise.allSettled([redis.del(sourceSheetsKey(id)), deleteSourceVectors(id, chunkCount)]);
    throw error;
  }
  return entry;
}

export async function setPlatformSourceEnabled(id: string, enabled: boolean) {
  await changeCatalog('toggle', id, String(enabled));
  return { id, enabled };
}

export async function removePlatformSource(source: SourceEntry) {
  await changeCatalog('retire', source.id, '');
  await deleteSourceVectors(source.id, source.chunkCount);
  if (source.parsed) await redis.del(sourceSheetsKey(source.id));
  await changeCatalog('remove', source.id, '');
  return { id: source.id };
}
