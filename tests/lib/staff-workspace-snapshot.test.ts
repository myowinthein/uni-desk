import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearStaffSnapshot, restoreStaffSnapshot, storeStaffSnapshot } from '@/app/workspace/staff/staff-snapshot';
import type { WorkspaceThread } from '@/lib/workspace/contracts';

const selected: WorkspaceThread = {
  conversation: { id: 'selected', studentId: 'primary', title: 'Engineering', mode: 'human',
    updatedAt: '2026-12-04T02:00:00Z', hasStudentMessage: true },
  messages: [],
};
const snapshot = {
  header: {
    workspaceKey: 'workspace', displayName: 'Demo Advising', waiting: 0,
    lifetime: { expiresAt: '2026-12-04T02:00:00Z', maxExpiresAt: '2026-12-04T05:00:00Z' },
  },
  panels: { chats: { conversations: [selected.conversation], studentNames: {} } },
  threads: { selected },
  readAt: { header: 1000, chats: 1000, 'thread:selected': 1000, 'thread:dropped': 1000 },
};

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

afterEach(() => vi.unstubAllGlobals());

it('restores the selected thread only for the verified workspace and clears it on end', () => {
  storeStaffSnapshot(snapshot, 'selected');
  clearStaffSnapshot('another-workspace');
  const restored = restoreStaffSnapshot('workspace');
  expect(restored?.threads).toEqual({ selected });
  expect(restored?.readAt).not.toHaveProperty('thread:dropped');
  expect(restoreStaffSnapshot('another-workspace')).toBeUndefined();
  storeStaffSnapshot(snapshot, 'selected');
  clearStaffSnapshot('workspace');
  expect(restoreStaffSnapshot('workspace')).toBeUndefined();
});

it('keeps the roster of conversations without marking an oversized thread as cached', () => {
  const thread = { ...selected, messages: [{ id: 'large', role: 'guest' as const,
    text: 'a'.repeat(200_000), timestamp: selected.conversation.updatedAt }] };
  storeStaffSnapshot({ ...snapshot, threads: { selected: thread } }, 'selected');
  expect(restoreStaffSnapshot('workspace')).toMatchObject({ panels: snapshot.panels, threads: {},
    readAt: { header: 1000, chats: 1000 } });
  expect(restoreStaffSnapshot('workspace')?.readAt).not.toHaveProperty('thread:selected');
});
