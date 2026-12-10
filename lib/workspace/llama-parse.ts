import { setTimeout as delay } from 'node:timers/promises';
import { WorkspaceError } from './error';

const llamaOrigin = 'https://api.cloud.llamaindex.ai';
const filesPath = '/api/v1/beta/files';
const parsePath = '/api/v2/parse';
const parseTimeoutMs = 40_000;
const cleanupTimeoutMs = 6_000;

type ParsePhase = 'upload' | 'start' | 'poll';

class LlamaRequestError extends WorkspaceError {
  constructor(message: string, status: number, readonly retryable = false, readonly retryAfterMs?: number) {
    super(message, status);
  }
}

function retryAfterMs(value: string | null) {
  if (!value) return undefined;
  const delayMs = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delayMs) ? Math.max(0, delayMs) : undefined;
}

function serviceUnavailable() {
  return new LlamaRequestError('File processing is temporarily unavailable. Try again later.', 503);
}

function interrupted(format: string, wait?: number) {
  return new LlamaRequestError(`Couldn’t finish processing this ${format}. Try uploading it again.`, 503, true, wait);
}

function readFailure(format: string) {
  return new LlamaRequestError(`Couldn’t read this ${format}. Try another copy.`, 422);
}

function requestFailure(response: Response, phase: ParsePhase, format: string) {
  const { status } = response;
  console.warn('LlamaParse request failed', { phase, status });
  if (status === 402) return new LlamaRequestError('File processing credits are unavailable. Try again later.', 429);
  if (status === 429) {
    const wait = retryAfterMs(response.headers.get('Retry-After'));
    const seconds = Math.ceil((wait ?? 0) / 1000);
    const guidance = seconds > 0 && seconds <= 60 ? `Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.` : 'Try again later.';
    return new LlamaRequestError(`File processing is busy. ${guidance}`, 429, true, wait);
  }
  if (phase === 'poll' && [404, 410].includes(status)) {
    return new LlamaRequestError(`This ${format} processing job is no longer available. Upload the file again.`, 503);
  }
  if (phase !== 'poll' && ([413, 415].includes(status) || phase === 'upload' && [400, 422].includes(status))) {
    return readFailure(format);
  }
  if (status === 408 || status >= 500 || phase === 'poll' && status === 409) {
    return interrupted(format, retryAfterMs(response.headers.get('Retry-After')));
  }
  return serviceUnavailable();
}

async function llamaRequest<T>(apiKey: string, path: string, init: RequestInit, phase: ParsePhase, format: string) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${apiKey}`);
  let response: Response;
  try {
    response = await fetch(`${llamaOrigin}${path}`, { ...init, headers, cache: 'no-store', redirect: 'error' });
  } catch {
    init.signal?.throwIfAborted();
    console.warn('LlamaParse connection interrupted', { phase });
    throw interrupted(format);
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    throw requestFailure(response, phase, format);
  }
  try {
    return await response.json() as T;
  } catch {
    init.signal?.throwIfAborted();
    console.warn('LlamaParse returned unreadable data', { phase });
    throw interrupted(format);
  }
}

async function disposeParse(apiKey: string, file: string, job: string | undefined, finished: boolean) {
  const cleanup = AbortSignal.timeout(cleanupTimeoutMs);
  function discard(path: string, method: string) {
    return fetch(`${llamaOrigin}${path}`, {
      method, headers: { Authorization: `Bearer ${apiKey}` }, redirect: 'error', cache: 'no-store',
      signal: AbortSignal.any([cleanup, AbortSignal.timeout(2500)]),
    }).then(response => {
      void response.body?.cancel().catch(() => {});
      return response;
    }).catch(() => null);
  }
  const remove = async (path: string) => {
    let response = await discard(path, 'DELETE');
    if ((!response || response.status === 409 || response.status === 408 || response.status === 429 || response.status >= 500)
      && !cleanup.aborted) {
      const wait = Math.max(300, retryAfterMs(response?.headers.get('Retry-After') ?? null) ?? 0);
      if (wait <= 1500 && await delay(wait, true, { signal: cleanup }).catch(() => false)) {
        response = await discard(path, 'DELETE');
      }
    }
    return Boolean(response?.ok || response?.status === 404 || response?.status === 410);
  };
  if (job && !finished) await discard(`${job}/cancel`, 'POST');
  const removed = await Promise.all([remove(file), job ? remove(job) : true]);
  if (removed.includes(false)) console.warn('LlamaParse did not confirm cleanup of a temporary source import.');
}

export async function parseWithLlama<T extends { job?: { status?: string } }, R>(
  apiKey: string, bytes: Uint8Array, filename: string, mime: string, format: string,
  expand: 'markdown' | 'items', options: Record<string, unknown>, readResult: (result: T) => R,
) {
  const deadline = Date.now() + parseTimeoutMs;
  const signal = AbortSignal.timeout(parseTimeoutMs);
  let file: string | undefined;
  let job: string | undefined;
  let finished = false;
  try {
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(bytes)], { type: mime }), filename);
    form.set('purpose', 'parse');
    const upload = await llamaRequest<{ id?: string }>(apiKey, filesPath, { method: 'POST', body: form, signal }, 'upload', format);
    if (typeof upload?.id !== 'string' || !upload.id) throw interrupted(format);
    file = `${filesPath}/${encodeURIComponent(upload.id)}`;
    const created = await llamaRequest<{ id?: string }>(apiKey, parsePath, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({
        file_id: upload.id, tier: 'cost_effective', version: 'latest', disable_cache: true,
        ...options,
      }),
    }, 'start', format);
    if (typeof created?.id !== 'string' || !created.id) throw interrupted(format);
    job = `${parsePath}/${encodeURIComponent(created.id)}`;
    let failures = 0;
    while (true) {
      let result: T;
      try {
        result = await llamaRequest<T>(apiKey, `${job}?expand=${expand}`, { signal }, 'poll', format);
        if (!['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'].includes(result?.job?.status ?? '')) {
          console.warn('LlamaParse returned an unknown job status');
          throw interrupted(format);
        }
      } catch (error) {
        if (!(error instanceof LlamaRequestError) || !error.retryable || failures >= 2) throw error;
        const wait = Math.max(600 * 2 ** failures, error.retryAfterMs ?? 0);
        if (Date.now() + wait >= deadline) throw error;
        failures++;
        await delay(wait, undefined, { signal });
        continue;
      }
      failures = 0;
      const status = result.job?.status;
      if (status === 'COMPLETED') {
        finished = true;
        return readResult(result);
      }
      if (status === 'FAILED' || status === 'CANCELLED') {
        finished = true;
        console.warn('LlamaParse processing ended', { status });
        throw status === 'FAILED' ? readFailure(format) : interrupted(format);
      }
      await delay(1000, undefined, { signal });
    }
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    if (signal.aborted) throw new WorkspaceError(`Processing this ${format} took too long. Try a smaller file.`, 504);
    throw serviceUnavailable();
  } finally {
    if (file) await disposeParse(apiKey, file, job, finished);
  }
}
