export type ActiveWorkspace = { id: string; name: string; expiresAt: string };

export type PlatformWorkspaceActivity = ActiveWorkspace & {
  startedAt: string;
  lastActiveAt: string | null;
  students: { total: number; participating: number };
  sources: { total: number; inherited: number; csv: number; excel: number; pdf: number; websites: number; other: number };
  chats: { total: number; started: number; active: number; ended: number; empty: number; waiting: number };
  messages: { total: number; student: number; ai: number; staff: number };
};
