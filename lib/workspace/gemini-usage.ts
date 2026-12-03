import { randomUUID } from 'node:crypto';
import type { GenerateContentResponse } from '@google/generative-ai';
import { waitUntil } from '@vercel/functions';
import type { ModelId } from '@/app/chat/constants';
import { workspaceAnalyticsSchema } from './analytics-schema';
import { workspacePool } from './db';

export type GeminiPurpose = 'reply' | 'title' | 'summary';

export function recordWorkspaceGeneration(ownerId: string, purpose: GeminiPurpose, model: ModelId, response?: GenerateContentResponse) {
  waitUntil((async () => {
    const db = workspacePool();
    if (!(await workspaceAnalyticsSchema(db)).gemini) return;
    const usage = response?.usageMetadata;
    await db.query(
      `INSERT INTO workspace_gemini_usage (id, workspace_id, purpose, model, responded, input_tokens, output_tokens, total_tokens)
       SELECT $1, p.owner_id, $3, $4, $5, $6, $7, $8 FROM workspace_profile p WHERE p.owner_id = $2`,
      [randomUUID(), ownerId, purpose, model, Boolean(response), usage?.promptTokenCount ?? null,
        usage?.candidatesTokenCount ?? null, usage?.totalTokenCount ?? null],
    );
  })().catch(() => console.warn('Could not record workspace Gemini usage.')));
}
