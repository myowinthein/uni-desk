import { readPlatformGeminiModel } from '@/lib/gemini-platform-model';
import { isAvailableGeminiModel } from '@/lib/gemini-models';
import { workspacePool } from './db';
import type { WorkspaceModelState } from './contracts';

async function workspaceModel(ownerId: string) {
  // The read works during a rolling deployment before the optional column is added.
  const { rows: [row] } = await workspacePool().query<{ model: string | null }>(
    "SELECT to_jsonb(p)->>'gemini_model' AS model FROM workspace_profile p WHERE owner_id = $1",
    [ownerId],
  );
  return isAvailableGeminiModel(row?.model) ? row.model : null;
}

export async function workspaceModelState(ownerId: string): Promise<WorkspaceModelState> {
  const [preferred, { model: platform }] = await Promise.all([workspaceModel(ownerId), readPlatformGeminiModel()]);
  return { preferred, platform };
}
