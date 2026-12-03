import type { WorkspaceLifetimeData } from '@/lib/workspace/contracts';

const channelName = 'uni-desk:workspace-lifetime';

export type WorkspaceLifecycleNotice =
  | { kind: 'started' | 'extended'; workspaceKey: string; lifetime: WorkspaceLifetimeData }
  | { kind: 'ended'; workspaceKey: string };

export function announceWorkspaceLifecycle(notice: WorkspaceLifecycleNotice) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(notice);
  channel.close();
}

export function watchWorkspaceLifecycle(onNotice: (notice: WorkspaceLifecycleNotice) => void) {
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(channelName);
  if (channel) channel.onmessage = event => onNotice(event.data as WorkspaceLifecycleNotice);
  return () => channel?.close();
}
