import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { isAvailableGeminiModel } from '@/lib/gemini-models';
import { readPlatformGeminiModel, savePlatformGeminiModel } from '@/lib/gemini-platform-model';
import { adminAuthorizationFailure, workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

export async function GET(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  try { return workspaceJson(await readPlatformGeminiModel()); }
  catch (error) { return workspaceFailure(error); }
}

export async function PUT(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to change the platform default model.' }, 403);
  try {
    const body = await workspaceBody(request, 4096);
    const model = body?.model;
    if (model !== null && !isAvailableGeminiModel(model)) return workspaceJson({ error: 'Choose an available model.' }, 400);
    return workspaceJson(await savePlatformGeminiModel(model));
  } catch (error) { return workspaceFailure(error); }
}
