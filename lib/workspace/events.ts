import { redis } from '@/lib/redis';

export function workspaceChannel(ownerId: string) {
  return `workspace:${ownerId}:events`;
}

export async function publishWorkspace(ownerId: string) {
  try {
    await redis.publish(workspaceChannel(ownerId), 'update');
  } catch {
    // The event only prompts clients to refresh the committed database state.
  }
}
