import { createHash } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { studentWorkspaceLifetime } from '@/lib/workspace/student-defaults';
import { type NextRequest } from 'next/server';
import { redis } from '@/lib/redis';
import { WorkspaceVectorDeletionError } from '@/lib/workspace/delete-account.mjs';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';
import { withWorkspace, workspaceBody, WorkspaceError, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';
import { rootWorkspaceId } from '@/lib/workspace/support';
import {
  cleanupTemporaryWorkspaces, createTemporaryWorkspace, deleteSupportedWorkspace, deleteTemporaryWorkspace,
  extendSupportedWorkspace, extendTemporaryWorkspace, temporarySession, temporaryWorkspaceStatus, TEMPORARY_COOKIE, TEMPORARY_MAX_SECONDS,
} from '@/lib/workspace/temporary';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (rootWorkspaceId(request) !== null) return workspaceJson({ error: 'Use Staff View to read this workspace.' }, 403);
  try {
    const status = await temporaryWorkspaceStatus(request.headers);
    return workspaceJson({ status, expiresInMs: status ? Math.max(0, Date.parse(status.lifetime.expiresAt) - Date.now()) : 0 });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  if (rootWorkspaceId(request) !== null) return workspaceJson({ error: 'Open the demo to create a workspace.' }, 403);
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to start a workspace.' }, 403);
  try {
    const previous = await temporarySession(request.headers, true);
    if (previous && previous.expiresAt > new Date()) return workspaceJson({ ready: true });
    const ip = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local';
    const identity = createHash('sha256').update(ip).digest('hex');
    const hour = Math.floor(Date.now() / 3600000);
    const day = Math.floor(Date.now() / 86400000);
    const limited = await redis.eval(
      `for i, key in ipairs(KEYS) do
         if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[i * 2 - 1]) then return 1 end
       end
       for i, key in ipairs(KEYS) do
         if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[i * 2]) end
       end
       return 0`,
      [`limit:{temporary-workspace}:${identity}:${hour}`, `limit:{temporary-workspace}:site:${hour}`, `limit:{temporary-workspace}:site-day:${day}`],
      [5, 3600, 50, 3600, 200, 86400],
    );
    if (Number(limited)) return workspaceJson({ error: 'The demo has reached its workspace creation limit. Please try again later.' }, 429);
    const { token, seed } = await createTemporaryWorkspace();
    // Keep opportunistic cleanup between scheduled runs off the creation path.
    waitUntil(cleanupTemporaryWorkspaces(3).catch(() => {}));
    const response = workspaceJson({ ready: true, seed }, 201);
    response.cookies.set(TEMPORARY_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: request.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
      path: '/', maxAge: TEMPORARY_MAX_SECONDS,
    });
    return response;
  } catch (error) { return workspaceFailure(error); }
}

export async function PATCH(request: NextRequest) {
  if (rootWorkspaceId(request) !== null) {
    return withWorkspace(request, async ownerId => {
      const expiry = await expectedExtensionExpiry(request);
      return publishExtension(request, expiry ? await extendSupportedWorkspace(ownerId, expiry) : await extendSupportedWorkspace(ownerId));
    });
  }
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to extend a workspace.' }, 403);
  try {
    const expected = request.headers.get('x-uni-desk-workspace');
    const expiry = await expectedExtensionExpiry(request);
    return await publishExtension(request, expiry ? await extendTemporaryWorkspace(request.headers, expected, expiry)
      : await extendTemporaryWorkspace(request.headers, expected));
  } catch (error) { return workspaceFailure(error); }
}

async function expectedExtensionExpiry(request: NextRequest) {
  if (!request.body) return undefined;
  const body = await workspaceBody(request, 256);
  const expiry = body?.expectedExpiry;
  if (typeof expiry !== 'string' || !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString() !== expiry) {
    throw new WorkspaceError('Could not read the current workspace expiry.', 400);
  }
  return expiry;
}

async function publishExtension(request: NextRequest, lifetime: Awaited<ReturnType<typeof extendTemporaryWorkspace>>) {
  if (!lifetime) return workspaceJson({ error: 'This workspace has expired or reached its four-hour limit.' }, 409);
  const result = studentWorkspaceLifetime(lifetime);
  if (!lifetime.alreadyExtended) await publishWorkspace(lifetime.ownerId, { kind: 'lifetime', lifetime: result, origin: workspaceEventOrigin(request) });
  return workspaceJson(lifetime.alreadyExtended ? { ...result, alreadyExtended: true } : result);
}

function endFailure(error: unknown) {
  if (error instanceof WorkspaceVectorDeletionError) {
    console.error('Workspace end failed:', error.message);
    return workspaceJson({ error: 'We couldn’t confirm removal of indexed sources. Try ending the workspace again later.' }, 503);
  }
  return workspaceFailure(error);
}

export async function DELETE(request: NextRequest) {
  if (rootWorkspaceId(request) !== null) {
    return withWorkspace(request, async ownerId => {
      try {
        await deleteSupportedWorkspace(ownerId);
        await publishWorkspace(ownerId, { kind: 'ended', origin: workspaceEventOrigin(request) });
        return workspaceJson({ removed: true });
      } catch (error) { return endFailure(error); }
    });
  }
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk before deleting a workspace.' }, 403);
  try {
    const current = await temporarySession(request.headers, true);
    const expected = request.headers.get('x-uni-desk-workspace');
    if (expected && current?.id !== expected) return workspaceJson({ error: 'Your workspace changed. Open it again to continue.' }, 401);
    if (current) {
      await deleteTemporaryWorkspace(current.email);
      await publishWorkspace(current.id, { kind: 'ended', origin: workspaceEventOrigin(request) });
    }
    const response = workspaceJson({ removed: true });
    response.cookies.set(TEMPORARY_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
    return response;
  } catch (error) { return endFailure(error); }
}
