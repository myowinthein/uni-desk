import type { SessionMode, SessionMessage } from '@/lib/types';
import type { ModelId } from '@/app/chat/constants';

export const WORKSPACE_MAX_UPLOAD_BYTES = 262_144;
export const WORKSPACE_MAX_SOURCE_ROWS = 500;
export const WORKSPACE_MAX_SOURCES = 5;

export type WorkspaceConversation = { id: string; title: string; mode: SessionMode; updatedAt: string; revision?: number; messageCount?: number; hasStudentMessage: boolean; preview?: string | null; geminiModel?: ModelId | null };
export function isStaffConversation({ mode, hasStudentMessage }: Pick<WorkspaceConversation, 'mode' | 'hasStudentMessage'>) {
  return hasStudentMessage || mode === 'requested' || mode === 'human';
}

export type WorkspaceMessage = SessionMessage & { id: string; kind?: 'summary' };
export type WorkspaceModeUpdate = Pick<WorkspaceConversation, 'id' | 'mode' | 'revision' | 'updatedAt'>;
export type WorkspaceSource = { id: string; filename: string; rowCount: number; createdAt: string; institutions: string[] };
export type WorkspaceSheet = { name: string; headers: string[]; rows: string[][] };

export type WorkspaceStudent = { name: string; program: string };

export type WorkspaceData = {
  student: WorkspaceStudent;
  lifetime: { expiresAt: string; maxExpiresAt: string };
  profile: { email: string; displayName: string | null };
  conversations: WorkspaceConversation[];
  sources: WorkspaceSource[];
};

export type WorkspaceThread = { conversation: WorkspaceConversation; messages: WorkspaceMessage[] };
