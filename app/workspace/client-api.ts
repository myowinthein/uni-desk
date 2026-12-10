import { retryWorkspaceRead, workspaceReadRetryHeader } from '@/lib/workspace/database-error.mjs';

export class WorkspaceRequestError extends Error {
  constructor(message: string, readonly status: number, readonly messageSaved = false, readonly spreadsheetFallback = false) {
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

export type WorkspaceRequestScope = { workspaceId?: string; workspaceKey?: string; assistToken?: string };

export function workspaceRequestHeaders({ workspaceKey, workspaceId, assistToken }: WorkspaceRequestScope) {
  return {
    ...(assistToken ? { 'x-uni-desk-assist': assistToken } : {}),
    ...(workspaceKey ? { 'x-uni-desk-workspace': workspaceKey } : {}),
    ...(workspaceKey || workspaceId ? { 'x-uni-desk-view': workspaceRequestOrigin() } : {}),
  };
}

export async function workspaceApi<T>(route = '', { body, method = 'GET', signal, workspaceId, assistToken, workspaceKey, studentWorkspaceKey }: WorkspaceRequestScope & {
  body?: unknown; method?: string; signal?: AbortSignal; studentWorkspaceKey?: string;
} = {}): Promise<T> {
  const expectedWorkspace = workspaceKey ?? studentWorkspaceKey;
  const url = workspaceUrl(route, workspaceId);
  const [path, query] = route.split('?');
  const readOnly = method === 'GET' && path !== '/cleanup' && path !== '/stream' && !new URLSearchParams(query).has('summary');
  const request = () => fetch(url, {
    method, signal, cache: 'no-store',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...workspaceRequestHeaders({ workspaceKey: expectedWorkspace, workspaceId, assistToken }),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const response = await (readOnly ? retryWorkspaceRead(request, canRetryDatabaseResponse, signal) : request());
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && expectedWorkspace && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(workspaceInvalidatedEvent, { detail: expectedWorkspace }));
    }
    throw new WorkspaceRequestError(payload?.error || 'The request failed. Try again.', response.status,
      payload?.messageSaved === true, payload?.spreadsheetFallback === true);
  }
  return payload as T;
}

export function canRetryDatabaseResponse(response: Response) {
  return response.status === 503 && response.headers.get(workspaceReadRetryHeader) === '1';
}
