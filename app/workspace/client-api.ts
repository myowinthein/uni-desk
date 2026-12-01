export class WorkspaceRequestError extends Error {
  constructor(message: string, readonly status: number, readonly messageSaved = false) {
    super(message);
  }
}

export function workspaceUrl(route = '', workspaceId?: string) {
  const path = `/api/workspace${route}`;
  return workspaceId ? `${path}${path.includes('?') ? '&' : '?'}workspace=${encodeURIComponent(workspaceId)}` : path;
}

export async function workspaceApi<T>(route = '', { body, method = 'GET', signal, workspaceId, assistToken }: {
  body?: unknown; method?: string; signal?: AbortSignal; workspaceId?: string; assistToken?: string;
} = {}): Promise<T> {
  const response = await fetch(workspaceUrl(route, workspaceId), {
    method, signal, cache: 'no-store',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(assistToken ? { 'x-uni-desk-assist': assistToken } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new WorkspaceRequestError(payload?.error || 'The request failed. Try again.', response.status, payload?.messageSaved === true);
  }
  return payload as T;
}
