import type { SessionMode, SessionMessage } from '@/lib/types';

export const WORKSPACE_MAX_UPLOAD_BYTES = 262_144;
export const WORKSPACE_MAX_SOURCE_ROWS = 500;
export const WORKSPACE_MAX_SOURCES = 5;

export type WorkspaceConversation = { id: string; title: string; mode: SessionMode; updatedAt: string };
export type WorkspaceMessage = SessionMessage & { id: string };
export type WorkspaceSource = { id: string; filename: string; rowCount: number; createdAt: string };
export type WorkspaceSheet = { name: string; headers: string[]; rows: string[][] };

export type WorkspaceData = {
  profile: { email: string; displayName: string | null };
  conversations: WorkspaceConversation[];
  sources: WorkspaceSource[];
};

export type WorkspaceThread = { conversation: WorkspaceConversation; messages: WorkspaceMessage[] };
