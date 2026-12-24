import type { NextRequest } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { verifyAdminToken } from '@/lib/admin-auth';
import { geminiGenerationOptions } from '@/lib/gemini-models';
import { readPlatformGeminiModel } from '@/lib/gemini-platform-model';
import { geminiKeyError } from '@/lib/gemini-key-format';
import { encryptGeminiKey, platformGemini, readGeminiSettings, writeGeminiSettings, type GeminiSettings, type GeminiSettingsView } from '@/lib/gemini-settings';
import { adminAuthorizationFailure, workspaceBody, WorkspaceError, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

function describe(settings: GeminiSettings): GeminiSettingsView {
  return {
    revision: settings.revision,
    keySource: settings.credential ? 'admin' : process.env.GEMINI_API_KEY ? 'environment' : 'none',
    canSaveKey: (process.env.GEMINI_SETTINGS_SECRET?.length ?? 0) >= 32,
  };
}

function settingsChanged() {
  return new WorkspaceError('Gemini settings changed. Refresh them and try again.', 409);
}

async function save(settings: GeminiSettings) {
  const next = await writeGeminiSettings(settings);
  if (!next) throw settingsChanged();
  return workspaceJson(describe(next));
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
    const key = typeof body?.key === 'string' ? body.key.trim() : '';
    const test = body?.test === true;
    const remove = body?.remove === true;
    if (!key && !test && !remove) return workspaceJson({ error: 'Enter a Gemini API key.' }, 400);
    const keyError = geminiKeyError(key);
    if (keyError) return workspaceJson({ error: keyError }, 400);
    const current = await readGeminiSettings();
    if (body?.revision !== undefined && body.revision !== current.revision) throw settingsChanged();
    if (key && !describe(current).canSaveKey) {
      return workspaceJson({ error: 'Configure server encryption before saving a key.' }, 503);
    }
    if (key || test) {
      const client = key ? new GoogleGenerativeAI(key) : (await platformGemini(current)).client;
      if (!client) return workspaceJson({ error: 'Add a Gemini key before testing the connection.' }, 400);
      const { model } = await readPlatformGeminiModel();
      try {
        await client.getGenerativeModel({ model, ...geminiGenerationOptions(model, 'minimal') }, { timeout: 8000 }).generateContent('Reply with OK.');
      } catch {
        return workspaceJson({ error: 'Gemini could not verify this key and model. Check access and quota.' }, 422);
      }
      if (test) return workspaceJson({ ok: true });
    }
    return await save({ revision: current.revision, credential: key ? encryptGeminiKey(key) : undefined });
  } catch (error) { return workspaceFailure(error); }
}
