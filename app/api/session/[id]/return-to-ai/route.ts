import type { NextRequest } from 'next/server';
import { checkGuestSession, getManagedGuestSession, sessionNotFound, UUID_RE } from '@/lib/guest-auth';
import { setTimedGuestMode } from '@/lib/timed-guest-chat';
import { setSessionMode } from '@/lib/session-actions';
import { redis, sessionModeKey } from '@/lib/redis';
import { workspaceSameOrigin, workspaceJson } from '@/lib/workspace/http';

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to change the conversation.' }, 403);
  const { id } = params;
  if (!UUID_RE.test(id)) return sessionNotFound();
  const access = await checkGuestSession(request, id);
  if (access.denied) return access.denied;
  const { meta } = await getManagedGuestSession(id);
  if (!meta) return sessionNotFound();
  if (meta.guestMaxExpiresAt) {
    const result = await setTimedGuestMode(id, meta, 'ai');
    if (result < 0) return workspaceJson({ error: 'This conversation is closed.' }, result === -1 ? 404 : 409);
  } else {
    if (await redis.get(sessionModeKey(id)) === 'ended') return workspaceJson({ error: 'This conversation has ended.' }, 409);
    await setSessionMode(id, 'ai');
  }
  return workspaceJson({ ok: true });
}
