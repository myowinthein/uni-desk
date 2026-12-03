import type { WorkspaceConversation, WorkspaceLifetimeData, WorkspaceMetrics, WorkspaceModelState, WorkspaceRoster, WorkspaceSource } from './contracts';

export const staffSections = [
  ['dashboard', 'Dashboard'], ['chats', 'Chats'], ['students', 'Students'], ['sources', 'Sources'], ['settings', 'Settings'],
] as const;

export type StaffSection = (typeof staffSections)[number][0];
export function isStaffSection(value: string | null): value is StaffSection {
  return staffSections.some(([section]) => section === value);
}

export type StaffWorkspaceHeader = { workspaceKey: string; displayName: string | null; lifetime: WorkspaceLifetimeData; waiting: number };
export type StaffWaitingChat = { id: string; studentId: string; studentName: string; title: string; requestedAt: string };
export type StaffDashboardData = { metrics: WorkspaceMetrics; studentCount: number; sourceCount: number; waiting: StaffWaitingChat[] };
export type StaffInbox = { conversations: WorkspaceConversation[]; studentNames: Record<string, string> };
export type StaffSources = { sources: WorkspaceSource[]; pdfUploadsEnabled: boolean; websiteImportsEnabled: boolean };
export type StaffSettings = { model: WorkspaceModelState };
export type StaffPanels = { dashboard: StaffDashboardData; chats: StaffInbox; students: WorkspaceRoster; sources: StaffSources; settings: StaffSettings };
export type StaffWorkspaceStart<Section extends StaffSection = StaffSection> = { header: StaffWorkspaceHeader; panel: StaffPanels[Section] };
