import { Index } from '@upstash/vector';

/** @param {string} workspaceId */
export function workspaceVectorNamespace(workspaceId) {
  return `workspace-${workspaceId}`;
}

export function workspaceVectorIndex(timeout = 1500) {
  const url = process.env.UPSTASH_VECTOR_REST_URL;
  const token = process.env.UPSTASH_VECTOR_REST_TOKEN;
  return url && token ? new Index({
    url, token, retry: { retries: 0 }, signal: () => AbortSignal.timeout(timeout),
  }) : null;
}
