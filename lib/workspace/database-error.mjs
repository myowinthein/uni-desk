/** @typedef {'temporary' | 'busy' | 'conflict' | 'unconfirmed' | 'unavailable'} WorkspaceDatabaseIssue */

export const workspaceReadRetryHeader = 'x-uni-desk-retry-read';

const networkCodes = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH', 'EAI_AGAIN', 'ENOTFOUND']);

export class WorkspaceDatabaseError extends Error {
  /** @param {WorkspaceDatabaseIssue} issue @param {string} [code] */
  constructor(issue, code) {
    super('Workspace database request failed');
    this.issue = issue;
    this.code = code;
  }
}

/** @param {unknown} error */
export function classifyWorkspaceDatabaseError(error) {
  if (error instanceof WorkspaceDatabaseError) return error;
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    && (/^[0-9A-Z]{5}$/.test(error.code) || networkCodes.has(error.code)) ? error.code : undefined;
  const message = error instanceof Error ? error.message : '';
  /** @type {WorkspaceDatabaseIssue} */
  let issue = 'unavailable';
  if (code === '40003' || code === '08007') issue = 'unconfirmed';
  else if (code === '40001' || code === '40P01') issue = 'conflict';
  else if (code === '53300' || code === '55P03' || /^(?:timeout exceeded when trying to connect|query_wait_timeout)\b/i.test(message)) issue = 'busy';
  else if (code && (networkCodes.has(code) || ['08000', '08001', '08003', '08006', '57P01', '57P02', '57P03'].includes(code))
    || /^connection terminated(?: unexpectedly| due to connection timeout)?$/i.test(message)) issue = 'temporary';
  return new WorkspaceDatabaseError(issue, code);
}

/** @param {WorkspaceDatabaseIssue} issue */
export function canRetryWorkspaceDatabaseRead(issue) {
  return issue === 'temporary' || issue === 'busy' || issue === 'unconfirmed';
}

/** @template T @param {() => Promise<T>} read @param {(result: T) => boolean} shouldRetry @param {AbortSignal} [signal] */
export async function retryWorkspaceRead(read, shouldRetry, signal) {
  const started = Date.now();
  const result = await read();
  if (!shouldRetry(result) || signal?.aborted || Date.now() - started >= 4000) return result;
  await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 250));
  signal?.throwIfAborted();
  return read();
}

/** @template T @param {() => Promise<T>} verify */
export async function readVerifiedSession(verify) {
  const result = await retryWorkspaceRead(async () => {
    try { return await verify(); }
    catch (error) {
      if (!(error instanceof WorkspaceDatabaseError)) throw error;
      return error;
    }
  }, value => value instanceof WorkspaceDatabaseError && canRetryWorkspaceDatabaseRead(value.issue));
  if (!(result instanceof WorkspaceDatabaseError)) return result;
  console.warn('Could not verify database-backed session', { issue: result.issue, code: result.code });
  return undefined;
}
