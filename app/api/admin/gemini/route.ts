import type { NextRequest } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { verifyAdminToken } from '@/lib/admin-auth';
import { isModel } from '@/app/chat/constants';
import { geminiKeyError } from '@/lib/gemini-key-format';
import { encryptGeminiKey, platformGemini, readGeminiSettings, writeGeminiSettings } from '@/lib/gemini-settings';
import { adminAuthorizationFailure, workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

function describe(settings: Awaited<ReturnType<typeof readGeminiSettings>>) {
  return {
    model: settings.model,
    keySource: settings.credential ? 'admin' : process.env.GEMINI_API_KEY ? 'environment' : 'none',
    canSaveKey: (process.env.GEMINI_SETTINGS_SECRET?.length ?? 0) >= 32,
  };
}

export async function GET(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  try { return workspaceJson(describe(await readGeminiSettings())); }
  catch (error) { return workspaceFailure(error); }
}

export async function PUT(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to change Gemini settings.' }, 403);
  try {
    const body = await workspaceBody(request, 4096);
    const model = body?.model;
    if (!isModel(model)) return workspaceJson({ error: 'Choose an available model.' }, 400);
    const current = await readGeminiSettings();
    const key = typeof body?.key === 'string' ? body.key.trim() : '';
    const keyError = geminiKeyError(key);
    if (keyError) return workspaceJson({ error: keyError }, 400);
    if (key && !describe(current).canSaveKey) {
      return workspaceJson({ error: 'Configure server encryption before saving a key.' }, 503);
    }
    if (key || body?.test === true) {
      const client = key ? new GoogleGenerativeAI(key) : (await platformGemini()).client;
      if (!client) return workspaceJson({ error: 'Add a Gemini key before testing the connection.' }, 400);
      try {
        await client.getGenerativeModel({ model }, { timeout: 8000 }).generateContent('Reply with OK.');
      } catch {
        return workspaceJson({ error: 'Gemini could not verify this key and model. Check access and quota.' }, 422);
      }
      if (body?.test === true) return workspaceJson({ ok: true });
    }
    const next = { model, credential: key ? encryptGeminiKey(key) : body?.remove === true ? undefined : current.credential };
    await writeGeminiSettings(next);
    return workspaceJson(describe(next));
  } catch (error) { return workspaceFailure(error); }
}
