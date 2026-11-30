export class WorkspaceRequestError extends Error {
  constructor(message: string, readonly status: number, readonly messageSaved = false) {
    super(message);
  }
}

export async function workspaceApi<T>(route = '', { body, method = 'GET', signal }: {
  body?: unknown; method?: string; signal?: AbortSignal;
} = {}): Promise<T> {
  const response = await fetch(`/api/workspace${route}`, {
    method, signal, cache: 'no-store',
    ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new WorkspaceRequestError(payload?.error || 'The request failed. Try again.', response.status, payload?.messageSaved === true);
  }
  return payload as T;
}
