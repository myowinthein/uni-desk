import type { SessionMode, SessionMessage } from '@/lib/types';
import type { ModelId } from '@/lib/gemini-models';
import type { WebsiteSource } from '@/lib/website-source';

export const WORKSPACE_MAX_UPLOAD_BYTES = 262_144;
export const CATALOG_MAX_SPREADSHEET_REQUEST_BYTES = 4 * 1024 * 1024;
export const SOURCE_FILENAME_MAX_LENGTH = 160;
export const WORKSPACE_MAX_PDF_BYTES = 2 * 1024 * 1024;
export const WORKSPACE_MAX_PDF_PAGES = 10;
export const WORKSPACE_PDF_PAGE_BUDGET = 20;
export const WORKSPACE_MAX_SOURCE_ROWS = 500;
export const WORKSPACE_MAX_SOURCES = 5;
export const WORKSPACE_MAX_STUDENTS = 3;
export const WORKSPACE_MAX_CONVERSATIONS = 40;
export const WORKSPACE_CHAT_SEARCH_MAX_LENGTH = 160;
export const PRIMARY_STUDENT_ID = 'primary';

export type WorkspaceConversation = { id: string; studentId: string; title: string; mode: SessionMode; updatedAt: string; requestedAt?: string | null; revision?: number; messageCount?: number; hasStudentMessage: boolean; preview?: string | null; geminiModel?: ModelId | null };
export function isStaffConversation({ mode, hasStudentMessage }: Pick<WorkspaceConversation, 'mode' | 'hasStudentMessage'>) {
  return hasStudentMessage || mode === 'requested' || mode === 'human';
}

type WorkspaceReplyAttempt = { replyPendingUntil?: string | null; replyRevision?: number | null; replyError?: string | null };

export function isWorkspaceReplyRetryable(attempt: WorkspaceReplyAttempt, revision: number, now: number) {
  // Older saved failures recorded an error without a revision.
  if (attempt.replyRevision == null) return Boolean(attempt.replyError);
  return attempt.replyRevision === revision && (Boolean(attempt.replyError) || Date.parse(attempt.replyPendingUntil ?? '') <= now);
}

export type WorkspaceMessage = SessionMessage & WorkspaceReplyAttempt & { id: string; kind?: 'summary' };
export type WorkspaceMessageMatch = { chatId: string; messageId: string; excerpt: string };
export type WorkspaceModeUpdate = Pick<WorkspaceConversation, 'id' | 'mode' | 'revision' | 'updatedAt' | 'requestedAt'>;
export type WorkspaceSource = { id: string; filename: string; rowCount: number; pageCount?: number | null; inherited: boolean; createdAt: string; institutions: string[]; website?: WebsiteSource };
export type WorkspaceSheet = { name: string; headers: string[]; rows: string[][]; website?: WebsiteSource; starterQuestions?: string[] };

export function isWorkspacePdf(filename: string) {
  return /\.pdf$/i.test(filename);
}

export type WorkspaceStudent = { id: string; name: string; program: string };
export type WorkspaceStudentRemoval = { removedStudentId: string; primaryStudent?: WorkspaceStudent };

export type WorkspaceMetrics = { conversations: number; messages: number; aiReplies: number; handoffs: number };

export type WorkspaceData = {
  workspaceKey?: string;
  student: WorkspaceStudent;
  students: WorkspaceStudent[];
  studentLimit: number;
  lifetime: { expiresAt: string; maxExpiresAt: string; serverNow?: string; startedAt?: string; extensionTimes?: string[] };
  profile: { email: string; displayName: string | null };
  conversations: WorkspaceConversation[];
  sources: WorkspaceSource[];
  pdfUploadsEnabled?: boolean;
  websiteImportsEnabled?: boolean;
};

export type WorkspaceThread = { conversation: WorkspaceConversation; messages: WorkspaceMessage[]; anchor?: string };

export type WorkspaceRoster = Pick<WorkspaceData, 'student' | 'students' | 'studentLimit' | 'profile'> & { primaryStudentRemovalEnabled?: boolean };
export type WorkspaceLifetimeData = WorkspaceData['lifetime'];
export type WorkspaceModelState = { preferred: ModelId | null; platform: ModelId };
export type StudentWorkspaceSeed = {
  workspaceKey: string;
  roster: WorkspaceRoster;
  lifetime: WorkspaceLifetimeData;
  studentId: string;
  chat?: { conversations: WorkspaceConversation[]; thread?: WorkspaceThread; prompts: string[] };
};

export type WorkspaceConversationUpdate = WorkspaceModeUpdate & {
  title?: string;
  geminiModel?: ModelId | null;
};

export type WorkspaceEvent =
  | { kind: 'thread'; id: string; origin?: string }
  | { kind: 'conversation'; conversation: WorkspaceConversation; origin?: string }
  | { kind: 'metadata'; conversation: WorkspaceConversationUpdate; modeChanged?: boolean; origin?: string }
  | ({ kind: 'roster'; student?: WorkspaceStudent; origin?: string } & Partial<WorkspaceStudentRemoval>)
  | { kind: 'organization'; displayName: string; origin?: string }
  | { kind: 'model'; state: WorkspaceModelState; origin?: string }
  | { kind: 'sources'; sourceId?: string; source?: WorkspaceSource; removed?: boolean; origin?: string }
  | { kind: 'ended'; origin?: string }
  | { kind: 'lifetime'; lifetime: WorkspaceLifetimeData; origin?: string };
