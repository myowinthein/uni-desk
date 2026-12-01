import { isModel } from '@/app/chat/constants';
import { workspacePool } from './db';

export async function workspaceModel(ownerId: string) {
  // The read works during a rolling deployment before the optional column is added.
  const { rows: [row] } = await workspacePool().query<{ model: string | null }>(
    "SELECT to_jsonb(p)->>'gemini_model' AS model FROM workspace_profile p WHERE owner_id = $1",
    [ownerId],
  );
  return isModel(row?.model) ? row.model : null;
}
