import { NextRequest, NextResponse } from 'next/server';
import { workspaceUser } from './auth';

export class WorkspaceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function workspaceJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function workspaceBodyText(request: NextRequest, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError('A request body is required.', 400);

  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > maxBytes) {
      void reader.cancel().catch(() => {});
      // Avoid draining an oversized request before responding.
      throw new WorkspaceError('The request is too large.', 413);
    }
    body += decoder.decode(value, { stream: true });
  }

  return body + decoder.decode();
}

export async function workspaceBody(request: NextRequest, maxBytes = 24_000) {
  const body = await workspaceBodyText(request, maxBytes);
  try {
    return JSON.parse(body) as Record<string, unknown> | null;
  } catch {
    throw new WorkspaceError('Could not read the request.', 400);
  }
}

export async function withWorkspace(request: NextRequest, handle: (userId: string, email: string) => Promise<Response>) {
  try {
    if (request.method !== 'GET' && request.headers.get('sec-fetch-site') === 'cross-site') {
      return workspaceJson({ error: 'Open Uni Desk before changing your workspace.' }, 403);
    }
    const user = await workspaceUser(request.headers);
    if (!user) return workspaceJson({ error: 'Sign in to open your workspace.' }, 401);
    return await handle(user.id, user.email);
  } catch (error) {
    return workspaceFailure(error);
  }
}

export function workspaceFailure(error: unknown) {
  if (error instanceof WorkspaceError) return workspaceJson({ error: error.message }, error.status);
  console.error('Workspace request failed');
  return workspaceJson({ error: 'The workspace is temporarily unavailable. Try again.' }, 503);
}
