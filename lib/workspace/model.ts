import { isAvailableGeminiModel, isModelId } from '@/lib/gemini-models';
import { readGeminiSettings } from '@/lib/gemini-settings';
import { workspacePool } from './db';
import type { WorkspaceModelState } from './contracts';

export async function workspaceModel(ownerId: string) {
  // The read works during a rolling deployment before the optional column is added.
  const { rows: [row] } = await workspacePool().query<{ model: string | null }>(
    "SELECT to_jsonb(p)->>'gemini_model' AS model FROM workspace_profile p WHERE owner_id = $1",
    [ownerId],
  );
  return isModelId(row?.model) ? row.model : null;
}

export async function workspaceModelState(ownerId: string): Promise<WorkspaceModelState> {
  const [preferred, settings] = await Promise.all([workspaceModel(ownerId), readGeminiSettings()]);
  return { preferred: isAvailableGeminiModel(preferred, settings.models) ? preferred : null,
    platform: settings.model, models: settings.models };
}
