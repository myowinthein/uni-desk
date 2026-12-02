import { setTimeout as delay } from 'node:timers/promises';
import { WorkspaceError } from './error';

const llamaOrigin = 'https://api.cloud.llamaindex.ai';
const filesPath = '/api/v1/beta/files';
const parsePath = '/api/v2/parse';

async function llamaRequest<T>(apiKey: string, path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${apiKey}`);
  const response = await fetch(`${llamaOrigin}${path}`, { ...init, headers, cache: 'no-store', redirect: 'error' });
  if (response.status === 402 || response.status === 429) {
    throw new WorkspaceError('LlamaParse has reached its usage limit. Try the standard spreadsheet importer or try again later.', 429);
  }
  if (!response.ok) throw new WorkspaceError('LlamaParse is temporarily unavailable. Try the standard spreadsheet importer or try again later.', 503);
  return await response.json() as T;
}

async function disposeParse(apiKey: string, file: string, job: string | undefined, finished: boolean) {
  const discard = async (path: string, method: string) => {
    const response = await fetch(`${llamaOrigin}${path}`, {
      method, headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(3000), redirect: 'error', cache: 'no-store',
    }).catch(() => null);
    return Boolean(response?.ok || response?.status === 404);
  };
  if (job && !finished) await discard(`${job}/cancel`, 'POST');
  const removed = await Promise.all([discard(file, 'DELETE'), job ? discard(job, 'DELETE') : true]);
  if (removed.includes(false)) console.warn('LlamaParse did not confirm cleanup of a temporary source import.');
}

export async function parseWithLlama<T extends { job?: { status?: string } }, R>(
  apiKey: string, bytes: Uint8Array, filename: string, mime: string, format: string,
  expand: 'markdown' | 'items', options: Record<string, unknown>, readResult: (result: T) => R,
) {
  const signal = AbortSignal.timeout(40_000);
  let file: string | undefined;
  let job: string | undefined;
  let finished = false;
  try {
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(bytes)], { type: mime }), filename);
    form.set('purpose', 'parse');
    const upload = await llamaRequest<{ id?: string }>(apiKey, filesPath, { method: 'POST', body: form, signal });
    if (!upload.id) throw new Error('Missing file ID');
    file = `${filesPath}/${encodeURIComponent(upload.id)}`;
    const created = await llamaRequest<{ id?: string }>(apiKey, parsePath, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({
        file_id: upload.id, tier: 'cost_effective', version: 'latest', disable_cache: true,
        ...options,
      }),
    });
    if (!created.id) throw new Error('Missing job ID');
    job = `${parsePath}/${encodeURIComponent(created.id)}`;
    while (true) {
      const result = await llamaRequest<T>(apiKey, `${job}?expand=${expand}`, { signal });
      const status = result.job?.status;
      if (status === 'COMPLETED') {
        finished = true;
        return readResult(result);
      }
      if (status !== 'PENDING' && status !== 'RUNNING') {
        finished = true;
        throw new WorkspaceError(`Could not read this ${format}. Try another copy.`, 422);
      }
      await delay(1000, undefined, { signal });
    }
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    if (signal.aborted) throw new WorkspaceError(`Processing this ${format} took too long. Try a smaller file.`, 504);
    throw new WorkspaceError('LlamaParse is temporarily unavailable. Try the standard spreadsheet importer or try again later.', 503);
  } finally {
    if (file) await disposeParse(apiKey, file, job, finished);
  }
}
