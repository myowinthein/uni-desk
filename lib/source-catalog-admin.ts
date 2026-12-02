import { randomUUID } from 'node:crypto';
import { redis, SOURCES_KEY } from '@/lib/redis';
import { listPlatformSources, sourceSheetsKey } from '@/lib/source-catalog';
import type { SourceEntry } from '@/lib/types';
import { chunkCsv, deleteSourceVectors, indexSource } from '@/lib/vector';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { WorkspaceError } from '@/lib/workspace/error';

async function changeCatalog(action: 'add' | 'toggle' | 'retire' | 'remove', id: string, value: string) {
  const outcome = await redis.eval(
    `local saved = redis.call('GET', KEYS[1])
     local entries = saved and cjson.decode(saved) or {}
     local action = ARGV[1]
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
         else return 2 end
         redis.call('SET', KEYS[1], #entries > 0 and cjson.encode(entries) or '[]')
         return 1
       end
     end
     if action ~= 'add' then return 0 end
     table.insert(entries, cjson.decode(ARGV[3]))
     redis.call('SET', KEYS[1], cjson.encode(entries))
     return 1`,
    [SOURCES_KEY], [action, id, value],
  );
  if (outcome === 2) throw new WorkspaceError('A source with this filename already exists.', 409);
  if (outcome === 3) throw new WorkspaceError('Finish removing this source before changing its status.', 409);
  if (outcome !== 1) throw new WorkspaceError('Source not found.', 404);
}

export async function savePlatformSource(filename: string, sheets: WorkspaceSheet[]) {
  if ((await listPlatformSources()).some(source => source.filename === filename)) {
    throw new WorkspaceError('A source with this filename already exists.', 409);
  }
  const id = randomUUID();
  const csv = sheets.map(({ name, headers, rows }) => [
    ...(name || sheets.length > 1 ? [`# Sheet: ${(name || 'CSV').replace(/[\r\n]/g, ' ')}`] : []),
    ...[headers, ...rows].map(row => row.map(cell => `"${cell.replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`).join(',')),
  ].join('\n')).join('\n');
  const chunkCount = chunkCsv(csv, filename).length;
  const entry: SourceEntry = {
    id, filename, rowCount: sheets.reduce((total, { rows }) => total + rows.length, 0),
    uploadedAt: new Date().toISOString(), chunkCount, parsed: true, enabled: true,
  };
  try {
    await redis.set(sourceSheetsKey(id), sheets);
    await indexSource(id, filename, csv);
    await changeCatalog('add', filename, JSON.stringify(entry));
  } catch (error) {
    // Reconcile an uncertain catalog write before cleaning up the indexed rows.
    const saved = await listPlatformSources().catch(() => null);
    if (saved?.some(source => source.id === id)) return saved;
    if (saved) await Promise.allSettled([redis.del(sourceSheetsKey(id)), deleteSourceVectors(id, chunkCount)]);
    throw error;
  }
  return listPlatformSources();
}

export async function setPlatformSourceEnabled(id: string, enabled: boolean) {
  await changeCatalog('toggle', id, String(enabled));
  return listPlatformSources();
}

export async function removePlatformSource(source: SourceEntry) {
  await changeCatalog('retire', source.id, '');
  await deleteSourceVectors(source.id, source.chunkCount);
  if (source.parsed) await redis.del(sourceSheetsKey(source.id));
  await changeCatalog('remove', source.id, '');
  return listPlatformSources();
}
