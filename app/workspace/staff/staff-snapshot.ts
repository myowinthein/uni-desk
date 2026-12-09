import type { WorkspaceThread } from '@/lib/workspace/contracts';
import type { StaffPanels, StaffWorkspaceHeader } from '@/lib/workspace/staff-contracts';

const snapshotKey = 'uni-desk:staff-workspace:v1';
const maxLength = 192_000;

type StaffSnapshot = {
  header: StaffWorkspaceHeader;
  panels: Partial<StaffPanels>;
  threads: Record<string, WorkspaceThread>;
  readAt: Record<string, number>;
};

export function restoreStaffSnapshot(workspaceKey: string) {
  try {
    const raw = sessionStorage.getItem(snapshotKey);
    if (!raw) return;
    const saved = JSON.parse(raw) as StaffSnapshot;
    if (saved.header?.workspaceKey === workspaceKey && saved.panels && saved.threads && saved.readAt) return saved;
    sessionStorage.removeItem(snapshotKey);
  } catch { /* The workspace can still load without storage. */ }
}

export function storeStaffSnapshot(snapshot: StaffSnapshot, selected?: string) {
  try {
    const readAt = Object.fromEntries(Object.entries(snapshot.readAt)
      .filter(([key]) => key === 'header' || Object.hasOwn(snapshot.panels, key)));
    const withoutThread = { ...snapshot, threads: {}, readAt };
    const thread = selected ? snapshot.threads[selected] : undefined;
    if (thread) {
      const id = thread.conversation.id;
      const resource = `thread:${id}`;
      const value = JSON.stringify({ ...withoutThread, threads: { [id]: thread },
        readAt: { ...readAt, [resource]: snapshot.readAt[resource] } });
      if (value.length <= maxLength) { sessionStorage.setItem(snapshotKey, value); return; }
    }
    const fallback = JSON.stringify(withoutThread);
    if (fallback.length <= maxLength) sessionStorage.setItem(snapshotKey, fallback);
    else sessionStorage.removeItem(snapshotKey);
  } catch { /* The live workspace can continue without storage. */ }
}

export function clearStaffSnapshot(workspaceKey?: string) {
  try {
    const value = sessionStorage.getItem(snapshotKey);
    if (value && (!workspaceKey || JSON.parse(value).header?.workspaceKey === workspaceKey)) sessionStorage.removeItem(snapshotKey);
  } catch { /* Storage can be disabled. */ }
}
