import { Index } from '@upstash/vector';

export class VectorServiceError extends Error {
  /** @param {string} issue @param {number | undefined} status @param {number | undefined} retryAfter */
  constructor(issue, status = undefined, retryAfter = undefined) {
    super('Vector operation failed');
    this.issue = issue;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function vectorFailure(response, detail, reportedStatus) {
  const status = response.ok && Number.isInteger(reportedStatus) && reportedStatus >= 400 && reportedStatus < 600 ? reportedStatus : response.status;
  const message = typeof detail === 'string' ? detail : '';
  const retryHeader = response.headers.get('Retry-After');
  const wait = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader)
    : retryHeader ? Math.ceil((Date.parse(retryHeader) - Date.now()) / 1000) : undefined;
  const retryAfter = Number.isFinite(wait) ? Math.max(1, wait) : undefined;
  if (status === 401) return new VectorServiceError('configuration', status);
  if (/\b(?:daily|monthly|quota|capacity|namespace limit|bandwidth limit)\b/i.test(message)) return new VectorServiceError('capacity', status, retryAfter);
  if (status === 404 && /namespace.*(?:not found|does not exist)/i.test(message)) return new VectorServiceError('missing', status);
  if (status === 429) return new VectorServiceError('busy', status, retryAfter);
  if (status === 408 || status >= 500) return new VectorServiceError('temporary', status, retryAfter);
  if ([401, 403, 404, 405].includes(status) || /embedding model/i.test(message)) return new VectorServiceError('configuration', status);
  return new VectorServiceError('input', status);
}

export function retryableVectorIssue(error) {
  return error instanceof VectorServiceError && ['temporary', 'busy', 'capacity'].includes(error.issue);
}

/** @param {string} workspaceId */
export function workspaceVectorNamespace(workspaceId) {
  return `workspace-${workspaceId}`;
}

export function workspaceVectorIndex(timeout = 1500) {
  const url = process.env.UPSTASH_VECTOR_REST_URL;
  const token = process.env.UPSTASH_VECTOR_REST_TOKEN;
  if (!url || !token) return null;
  return new Index({
    async request({ path = [], body }) {
      let response;
      try {
        // SDK commands can supply an endpoint and its namespace in the same path element.
        response = await fetch([url.replace(/\/$/, ''), ...path].join('/'), {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeout),
        });
      } catch {
        throw new VectorServiceError('temporary');
      }
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.error) throw vectorFailure(response, data?.error, data?.status);
      if (!data || !Object.hasOwn(data, 'result') || data.result == null) throw new VectorServiceError('temporary', response.status);
      return { result: data.result };
    },
  });
}
