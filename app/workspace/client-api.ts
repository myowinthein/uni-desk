export class WorkspaceRequestError extends Error {
  constructor(message: string, readonly status: number, readonly messageSaved = false) {
    super(message);
  }
}

export function workspaceUrl(route = '', workspaceId?: string) {
  const path = `/api/workspace${route}`;
  return workspaceId ? `${path}${path.includes('?') ? '&' : '?'}workspace=${encodeURIComponent(workspaceId)}` : path;
}

export const workspaceInvalidatedEvent = 'uni-desk:workspace-invalidated';
let studentViewOrigin: string | undefined;

export function workspaceRequestOrigin() {
  return studentViewOrigin ??= crypto.randomUUID();
}

export async function workspaceApi<T>(route = '', { body, method = 'GET', signal, workspaceId, assistToken, studentWorkspaceKey }: {
  body?: unknown; method?: string; signal?: AbortSignal; workspaceId?: string; assistToken?: string; studentWorkspaceKey?: string;
} = {}): Promise<T> {
  const response = await fetch(workspaceUrl(route, workspaceId), {
    method, signal, cache: 'no-store',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(assistToken ? { 'x-uni-desk-assist': assistToken } : {}),
      ...(studentWorkspaceKey ? { 'x-uni-desk-workspace': studentWorkspaceKey, 'x-uni-desk-view': workspaceRequestOrigin() } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && studentWorkspaceKey && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(workspaceInvalidatedEvent, { detail: studentWorkspaceKey }));
    }
    throw new WorkspaceRequestError(payload?.error || 'The request failed. Try again.', response.status, payload?.messageSaved === true);
  }
  return payload as T;
}
