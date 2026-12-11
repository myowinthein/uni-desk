import type { NextRequest } from 'next/server';
import { isAvailableGeminiModel } from '@/lib/gemini-models';
import { readGeminiSettings } from '@/lib/gemini-settings';
import { workspacePool } from '@/lib/workspace/db';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { workspaceModelState } from '@/lib/workspace/model';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => workspaceJson(await workspaceModelState(ownerId)));
}

export async function PUT(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    const model = body?.model;
    const settings = await readGeminiSettings();
    if (model !== null && !isAvailableGeminiModel(model, settings.models)) return workspaceJson({ error: 'Choose an available model.' }, 400);
    await workspacePool().query('UPDATE workspace_profile SET gemini_model = $2 WHERE owner_id = $1', [ownerId, model]);
    const state = { preferred: model, platform: settings.model, models: settings.models };
    await publishWorkspace(ownerId, { kind: 'model', state, origin: workspaceEventOrigin(request) });
    return workspaceJson(state);
  });
}
