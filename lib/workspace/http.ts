import { NextRequest, NextResponse } from 'next/server';
import { temporarySession } from './temporary';
import { redis } from '@/lib/redis';
import { RedisServiceError } from '@/lib/redis-error';
import { assistKey, auditWorkspaceAction, canViewWorkspace, hashSupportToken, rootWorkspaceId } from './support';
import { WorkspaceError } from './error';
import { canRetryWorkspaceDatabaseRead, WorkspaceDatabaseError, workspaceReadRetryHeader } from './database-error.mjs';

export { WorkspaceError } from './error';

export function workspaceJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function workspaceSameOrigin(request: NextRequest) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const source = new URL(origin);
    return ['http:', 'https:'].includes(source.protocol) && source.host === request.headers.get('host');
  } catch {
    return false;
  }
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

const supportRoutes = /^\/api\/workspace(?:\/(?:stream|staff-view|model|metrics|profile|students|temporary|conversations\/[a-f0-9-]+|sources(?:\/(?:pdf|website|[a-f0-9-]+))?))?$/i;

export async function withWorkspace(
  request: NextRequest,
  handle: (userId: string, email: string, expiresAt: Date, support: boolean) => Promise<Response>,
) {
  try {
    const write = request.method !== 'GET';
    if (write && !workspaceSameOrigin(request)) {
      return workspaceJson({ error: 'Open Uni Desk before changing your workspace.' }, 403);
    }
    const id = rootWorkspaceId(request);
    if (id !== null) {
      const path = request.nextUrl.pathname;
      if (!supportRoutes.test(path)) return workspaceJson({ error: 'Action unavailable in support view.' }, 403);
      const session = await canViewWorkspace(request, id);
      if (!session) return workspaceJson({ error: 'This workspace is no longer available.' }, 404);
      if (write) {
        const token = request.headers.get('x-uni-desk-assist') ?? '';
        if (!/^[\w-]{43}$/.test(token) || await redis.get(assistKey(request, id)) !== hashSupportToken(token)) {
          return workspaceJson({ error: 'Choose Assist as staff before making changes.' }, 403);
        }
        await auditWorkspaceAction(request, id, `${request.method} ${path}`);
      }
      return await handle(id, '', session.expiresAt, true);
    }
    const user = await temporarySession(request.headers);
    if (!user) return workspaceJson({ error: 'Your temporary workspace has expired. Open a new workspace to continue.' }, 401);
    const expected = request.headers.get('x-uni-desk-workspace');
    if (expected && expected !== user.id) return workspaceJson({ error: 'Your workspace changed. Open it again to continue.' }, 401);
    return await handle(user.id, user.email, user.expiresAt, false);
  } catch (error) {
    return workspaceFailure(error);
  }
}

export function workspaceFailure(error: unknown) {
  if (error instanceof WorkspaceError) return workspaceJson({ error: error.message }, error.status);
  if (error instanceof RedisServiceError) {
    const message = error.outcomeUnknown ? 'Could not confirm the change. Check its status before trying again.'
      : error.issue === 'busy' ? 'This service is busy. Try again shortly.' : 'This service is temporarily unavailable. Try again later.';
    return workspaceJson({ error: message, storageIssue: error.issue }, 503);
  }
  if (error instanceof WorkspaceDatabaseError) {
    console.warn('Workspace database request failed', { issue: error.issue, code: error.code });
    const message = error.issue === 'unconfirmed' ? 'Could not confirm the change. Check its status before trying again.'
      : error.issue === 'conflict' ? 'The change could not be saved. Try again.'
        : error.issue === 'unavailable' ? 'This workspace service is unavailable.'
          : 'Could not reach the workspace. Try again shortly.';
    const response = workspaceJson({ error: message }, 503);
    if (canRetryWorkspaceDatabaseRead(error.issue)) response.headers.set(workspaceReadRetryHeader, '1');
    return response;
  }
  console.error('Workspace request failed');
  return workspaceJson({ error: 'The workspace is temporarily unavailable. Try again.' }, 503);
}

export async function adminAuthorizationFailure(verification: Promise<boolean>) {
  try { return await verification ? null : workspaceJson({ error: 'Unauthorized' }, 401); }
  catch (error) { return workspaceFailure(error); }
}

export function spreadsheetFallback(error = new WorkspaceError('LlamaParse is unavailable. Use the standard importer.', 503)) {
  return workspaceJson({ error: error.message, spreadsheetFallback: true }, error.status);
}
