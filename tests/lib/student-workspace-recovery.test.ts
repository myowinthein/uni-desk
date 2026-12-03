import { afterEach, expect, it, vi } from 'vitest';
import { clearStudentSnapshot, restoreStudentSnapshot, snapshotFromSeed, storeStudentSnapshot } from '@/app/workspace/student-snapshot';
import { mergeWorkspaceThreadChanges, workspaceThreadCursor } from '@/app/workspace/student-thread';
import type { StudentWorkspaceSeed, WorkspaceThread } from '@/lib/workspace/contracts';

const student = { id: 'primary', name: 'Demo Student', program: '' };
const conversation = { id: 'chat', studentId: student.id, title: 'Programs', mode: 'ai' as const,
  updatedAt: '2026-12-04T01:00:00Z', messageCount: 1, hasStudentMessage: true };
const question = { id: 'question', role: 'guest' as const, text: 'What can I study?', timestamp: conversation.updatedAt };
const answer = { id: 'answer', role: 'ai' as const, text: 'Computing.', timestamp: conversation.updatedAt };
const summary = { ...answer, id: 'summary', kind: 'summary' as const };
const seed: StudentWorkspaceSeed = {
  workspaceKey: 'workspace', studentId: student.id,
  roster: { student, students: [student], profile: { email: '', displayName: 'Demo' }, studentLimit: 1 },
  lifetime: { expiresAt: '2026-12-04T02:00:00Z', maxExpiresAt: '2026-12-04T05:00:00Z' },
  chat: { conversations: [conversation], thread: { conversation, messages: [question] }, prompts: [] },
};

afterEach(() => vi.unstubAllGlobals());

it('restores a bounded snapshot only for the server-verified workspace and clears it after ending', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const snapshot = snapshotFromSeed(seed);
  storeStudentSnapshot(snapshot);
  expect(restoreStudentSnapshot(seed.workspaceKey, '2026-12-04T01:30:00Z')?.threads.chat.messages).toEqual([question]);
  clearStudentSnapshot(seed.workspaceKey);
  expect(restoreStudentSnapshot(seed.workspaceKey, '2026-12-04T01:30:00Z')).toBeUndefined();
  storeStudentSnapshot(snapshot);
  expect(restoreStudentSnapshot('replacement', '2026-12-04T01:30:00Z')).toBeUndefined();
  storeStudentSnapshot(snapshot);
  expect(restoreStudentSnapshot(seed.workspaceKey, seed.lifetime.expiresAt)).toBeUndefined();
});

it('merges a reply from its cursor while preserving older messages and rejects a gap', () => {
  const older = { ...question, id: 'previous-question' };
  const current: WorkspaceThread = { conversation, messages: [older, question, summary] };
  expect(workspaceThreadCursor(current)).toBe(question.id);
  const delta = { conversation: { ...conversation, messageCount: 4 }, messages: [question, summary, answer], anchor: question.id };

  const merged = mergeWorkspaceThreadChanges(delta, current);
  expect(merged?.messages).toEqual([older, question, summary, answer]);
  expect(merged?.messages[0]).toBe(older);
  expect(mergeWorkspaceThreadChanges({ ...delta, anchor: 'missing-message' }, current)).toBeUndefined();
});
