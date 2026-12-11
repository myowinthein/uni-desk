import { defaultGeminiModel, isAvailableGeminiModel, type ModelId } from './gemini-models';
import { WorkspaceDatabaseError } from './workspace/database-error.mjs';
import { workspacePool } from './workspace/db';
import { WorkspaceError } from './workspace/error';

export type PlatformGeminiModel = { preferred: ModelId | null; model: ModelId };

export async function readPlatformGeminiModel(): Promise<PlatformGeminiModel> {
  try {
    const { rows: [row] } = await workspacePool().query<{ model_id: string | null }>(
      'SELECT model_id FROM public.platform_gemini_settings WHERE singleton',
    );
    const preferred = isAvailableGeminiModel(row?.model_id) ? row.model_id : null;
    return { preferred, model: preferred ?? defaultGeminiModel };
  } catch (error) {
    // Workspace requests can keep using the source default during a rolling deployment.
    if (error instanceof WorkspaceDatabaseError && error.code === '42P01') {
      return { preferred: null, model: defaultGeminiModel };
    }
    throw error;
  }
}

export async function savePlatformGeminiModel(preferred: ModelId | null): Promise<PlatformGeminiModel> {
  try {
    await workspacePool().query(
      `INSERT INTO public.platform_gemini_settings (singleton, model_id)
       VALUES (true, $1)
       ON CONFLICT (singleton) DO UPDATE SET model_id = EXCLUDED.model_id`,
      [preferred],
    );
    return { preferred, model: preferred ?? defaultGeminiModel };
  } catch (error) {
    if (error instanceof WorkspaceDatabaseError && error.code === '42P01') {
      throw new WorkspaceError('Run database setup before changing the platform default model.', 503);
    }
    throw error;
  }
}
