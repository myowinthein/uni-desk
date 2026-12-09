import type { WebsiteSource } from './website-source';

export interface SourceEntry {
  id: string;
  filename: string;
  rowCount: number;
  uploadedAt: string;
  chunkCount: number;
  pageCount?: number;
  enabled?: boolean;
  parsed?: boolean;
  removing?: boolean;
  website?: WebsiteSource;
}


export type SessionMode = 'ai' | 'requested' | 'human' | 'ended';

export interface SessionMessage {
  role: 'guest' | 'ai' | 'admin';
  text: string;
  timestamp: string;
  clientMessageId?: string;
  sources?: AnswerSource[];
}

export type AnswerEvidence = { kind: 'sample' | 'row' | 'excerpt' | 'page' | 'website'; id: string; title: string; excerpt: string; courseUrl?: string; sourceUrl?: string };

export type AnswerSource =
  | AnswerEvidence
  | { kind: 'web'; title: string; url: string };

export interface SessionRow {
  id: string;
  title: string;
  createdAt: string;
  lastActiveAt: string;
  mode: SessionMode;
}
