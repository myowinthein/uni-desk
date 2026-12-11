import { defaultGeminiModel, isAvailableGeminiModel } from '@/lib/gemini-models';
import { workspacePool } from './db';
import type { WorkspaceModelState } from './contracts';

export async function workspaceModel(ownerId: string) {
  // The read works during a rolling deployment before the optional column is added.
  const { rows: [row] } = await workspacePool().query<{ model: string | null }>(
    "SELECT to_jsonb(p)->>'gemini_model' AS model FROM workspace_profile p WHERE owner_id = $1",
    [ownerId],
  );
  return isAvailableGeminiModel(row?.model) ? row.model : null;
}

export async function workspaceModelState(ownerId: string): Promise<WorkspaceModelState> {
  return { preferred: await workspaceModel(ownerId), platform: defaultGeminiModel };
}
