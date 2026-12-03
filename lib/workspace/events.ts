import { redis } from '@/lib/redis';
import { UUID_RE } from '@/lib/uuid';
import type { WorkspaceEvent } from './contracts';

export function workspaceChannel(ownerId: string) {
  return `workspace:${ownerId}:events`;
}

export function workspaceEventOrigin(request: Request) {
  const origin = request.headers.get('x-uni-desk-view') ?? '';
  return UUID_RE.test(origin) ? origin : undefined;
}

export async function publishWorkspace(ownerId: string, event?: WorkspaceEvent) {
  try {
    await redis.publish(workspaceChannel(ownerId), event ? JSON.stringify(event) : 'update');
  } catch {
    // The event only prompts clients to refresh the committed database state.
  }
}
