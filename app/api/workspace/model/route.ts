import type { NextRequest } from 'next/server';
import { isModel } from '@/app/chat/constants';
import { readGeminiSettings } from '@/lib/gemini-settings';
import { workspacePool } from '@/lib/workspace/db';
import { withWorkspace, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { workspaceModel } from '@/lib/workspace/model';
import { publishWorkspace } from '@/lib/workspace/events';

export const dynamic = 'force-dynamic';

async function modelState(ownerId: string) {
  const [preferred, settings] = await Promise.all([workspaceModel(ownerId), readGeminiSettings()]);
  return { preferred, platform: settings.model };
}

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => workspaceJson(await modelState(ownerId)));
}

export async function PUT(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request);
    const model = body?.model;
    if (model !== null && !isModel(model)) return workspaceJson({ error: 'Choose an available model.' }, 400);
    await workspacePool().query('UPDATE workspace_profile SET gemini_model = $2 WHERE owner_id = $1', [ownerId, model]);
    await publishWorkspace(ownerId, { kind: 'roster' });
    return workspaceJson(await modelState(ownerId));
  });
}
