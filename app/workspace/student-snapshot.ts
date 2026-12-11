import type { StudentWorkspaceSeed, WorkspaceThread } from '@/lib/workspace/contracts';

const snapshotKey = 'uni-desk:student-workspace:v1';
const maxSnapshotLength = 192_000;
const starterQuestionVersion = 1;

export type StudentWorkspaceSnapshot = {
  seed: StudentWorkspaceSeed;
  readAt: Record<string, number>;
  threads: Record<string, WorkspaceThread>;
  selectedChats: Record<string, string>;
  justCreated?: boolean;
  starterQuestionVersion?: number;
};

export function snapshotFromSeed(seed: StudentWorkspaceSeed): StudentWorkspaceSnapshot {
  const id = seed.chat?.thread?.conversation.id;
  const now = Date.now();
  return {
    seed, threads: id && seed.chat?.thread ? { [id]: seed.chat.thread } : {},
    readAt: { roster: now, ...(seed.chat && { [`list:${seed.studentId}`]: now, prompts: now }), ...(id && { [`thread:${id}`]: now }) },
    selectedChats: id ? { [seed.studentId]: id } : {},
  };
}

export function clearStudentSnapshot(workspaceKey?: string) {
  try {
    const saved = sessionStorage.getItem(snapshotKey);
    if (saved && (!workspaceKey || JSON.parse(saved).seed?.workspaceKey === workspaceKey)) sessionStorage.removeItem(snapshotKey);
  } catch { /* Storage can be disabled. */ }
}

function discardSnapshotPrompts(snapshot: StudentWorkspaceSnapshot) {
  if (snapshot.seed.chat) snapshot.seed.chat.prompts = [];
  delete snapshot.readAt.prompts;
}

export function invalidateStudentSnapshotPrompts(workspaceKey?: string) {
  if (!workspaceKey) return;
  try {
    const saved = sessionStorage.getItem(snapshotKey);
    if (!saved) return;
    const snapshot = JSON.parse(saved) as StudentWorkspaceSnapshot;
    if (snapshot.seed.workspaceKey !== workspaceKey || !snapshot.seed.chat) return;
    discardSnapshotPrompts(snapshot);
    sessionStorage.setItem(snapshotKey, JSON.stringify(snapshot));
  } catch { /* Storage can be disabled. */ }
}

export function restoreStudentSnapshot(workspaceKey: string, verifiedAt: string) {
  try {
    const saved = sessionStorage.getItem(snapshotKey);
    if (!saved) return;
    const snapshot = JSON.parse(saved) as StudentWorkspaceSnapshot;
    if (snapshot.seed?.workspaceKey === workspaceKey && Array.isArray(snapshot.seed.roster?.students)
      && snapshot.threads && snapshot.selectedChats && snapshot.readAt
      && Date.parse(snapshot.seed.lifetime.expiresAt) > Date.parse(verifiedAt)) {
      if (snapshot.starterQuestionVersion !== starterQuestionVersion) discardSnapshotPrompts(snapshot);
      return snapshot;
    }
    clearStudentSnapshot();
  } catch { clearStudentSnapshot(); }
}

export function storeStudentSnapshot(snapshot: StudentWorkspaceSnapshot) {
  try {
    const threads = Object.fromEntries(Object.entries(snapshot.threads).slice(0, 2));
    const seed = snapshot.seed.chat ? { ...snapshot.seed, chat: { ...snapshot.seed.chat, thread: undefined } } : snapshot.seed;
    const value = { ...snapshot, seed, threads, starterQuestionVersion };
    const saved = JSON.stringify(value);
    const fallback = JSON.stringify({ ...value, threads: {} });
    if (fallback.length > maxSnapshotLength) { clearStudentSnapshot(); return; }
    sessionStorage.setItem(snapshotKey, saved.length <= maxSnapshotLength ? saved : fallback);
  } catch { /* The live workspace can continue without persistence. */ }
}
