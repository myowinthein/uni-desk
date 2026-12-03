import type { WorkspaceConversation, WorkspaceLifetimeData, WorkspaceModelState, WorkspaceRoster, WorkspaceSource } from './contracts';

export const staffSections = [
  ['dashboard', 'Dashboard'], ['chats', 'Chats'], ['students', 'Students'], ['sources', 'Sources'], ['settings', 'Settings'],
] as const;

export type StaffSection = (typeof staffSections)[number][0];
export function isStaffSection(value: string | null): value is StaffSection {
  return staffSections.some(([section]) => section === value);
}

export type StaffWorkspaceHeader = { workspaceKey: string; displayName: string | null; lifetime: WorkspaceLifetimeData; waiting: number };
export type StaffWaitingChat = { id: string; studentId: string; studentName: string; title: string; requestedAt: string };
export type StaffMessageCounts = { student: number; ai: number; staff: number; total: number };
export type StaffStudentActivity = { id: string; title: string; studentId: string; studentName: string; preview: string; lastActiveAt: string };
export type StaffSourceMetrics = {
  total: number; enabled: number; inherited: number; csv: number; excel: number; pdf: number; websites: number; other: number;
  csvRows: number; excelRows: number; pdfPages: number; bytes: number | null; filesWithSize: number;
};
export type StaffGeminiUsage = {
  purpose: 'reply' | 'title' | 'summary'; model: string; requests: number; failures: number;
  inputTokens: number | null; outputTokens: number | null; totalTokens: number | null; measured: number;
};
export type StaffDashboardData = {
  students: { total: number; participating: number; conversationsPerStudent: number | null; messagesPerStudent: number | null };
  conversations: { total: number; active: number; ended: number; empty: number; ai: number; staff: number; waiting: number };
  messages: StaffMessageCounts;
  replyTimes: { role: 'ai' | 'staff'; fastestSeconds: number; averageSeconds: number; slowestSeconds: number; samples: number }[];
  activity: (StaffMessageCounts & { start: string; end: string })[];
  activityWindow: { startedAt: string; intervalMinutes: number } | null;
  observedAt: string;
  replyModels: Record<string, number>;
  gemini: StaffGeminiUsage[] | null;
  sources: StaffSourceMetrics;
  waiting: StaffWaitingChat[];
  recent: StaffStudentActivity[];
};
export type StaffInbox = { conversations: WorkspaceConversation[]; studentNames: Record<string, string> };
export type StaffSources = { sources: WorkspaceSource[]; pdfUploadsEnabled: boolean; websiteImportsEnabled: boolean };
export type StaffSettings = { model: WorkspaceModelState };
export type StaffPanels = { dashboard: StaffDashboardData; chats: StaffInbox; students: WorkspaceRoster; sources: StaffSources; settings: StaffSettings };
export type StaffWorkspaceStart<Section extends StaffSection = StaffSection> = { header: StaffWorkspaceHeader; panel: StaffPanels[Section] };
