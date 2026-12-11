import type { NextRequest } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { verifyAdminToken } from '@/lib/admin-auth';
import { GEMINI_MODEL_LABEL_MAX_LENGTH, isAvailableGeminiModel, isModelId, type GeminiSettingsView } from '@/lib/gemini-models';
import { geminiKeyError } from '@/lib/gemini-key-format';
import { encryptGeminiKey, platformGemini, readGeminiSettings, writeGeminiSettings, type GeminiSettings } from '@/lib/gemini-settings';
import { adminAuthorizationFailure, workspaceBody, WorkspaceError, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

function describe(settings: GeminiSettings): GeminiSettingsView {
  return {
    model: settings.model,
    models: settings.models,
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
    const current = await readGeminiSettings();
    if (body?.revision !== undefined && body.revision !== current.revision) throw settingsChanged();
    const model = body?.model;
    if (!isAvailableGeminiModel(model, current.models)) return workspaceJson({ error: 'Choose an available model.' }, 400);
    const key = typeof body?.key === 'string' ? body.key.trim() : '';
    const keyError = geminiKeyError(key);
    if (keyError) return workspaceJson({ error: keyError }, 400);
    if (key && !describe(current).canSaveKey) {
      return workspaceJson({ error: 'Configure server encryption before saving a key.' }, 503);
    }
    if (key || body?.test === true) {
      const client = key ? new GoogleGenerativeAI(key) : (await platformGemini(current)).client;
      if (!client) return workspaceJson({ error: 'Add a Gemini key before testing the connection.' }, 400);
      try {
        await client.getGenerativeModel({ model }, { timeout: 8000 }).generateContent('Reply with OK.');
      } catch {
        return workspaceJson({ error: 'Gemini could not verify this key and model. Check access and quota.' }, 422);
      }
      if (body?.test === true) return workspaceJson({ ok: true });
    }
    return await save({ ...current, model, credential: key ? encryptGeminiKey(key) : body?.remove === true ? undefined : current.credential });
  } catch (error) { return workspaceFailure(error); }
}

export async function PATCH(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to change Gemini settings.' }, 403);
  try {
    const body = await workspaceBody(request, 4096);
    const action = body?.action;
    if (action !== 'add' && action !== 'rename' && action !== 'remove') {
      throw new WorkspaceError('Choose a model action.', 400);
    }
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!isModelId(id)) throw new WorkspaceError('Enter a Gemini model ID.', 400);
    const current = await readGeminiSettings();
    if (body?.revision !== current.revision) throw settingsChanged();
    const exists = isAvailableGeminiModel(id, current.models);
    if (action === 'add' && exists) throw new WorkspaceError('This model is already in the list.', 409);
    if (action !== 'add' && !exists) throw new WorkspaceError('This model is no longer in the list.', 404);
    if (action === 'remove') {
      if (id === current.model) throw new WorkspaceError('Choose another default model before removing this one.', 409);
      return await save({ ...current, models: current.models.filter(model => model.id !== id) });
    }
    const label = typeof body?.label === 'string' ? body.label.trim() : '';
    if (label.length > GEMINI_MODEL_LABEL_MAX_LENGTH || (action === 'rename' && !label)) {
      throw new WorkspaceError(`Enter a model name up to ${GEMINI_MODEL_LABEL_MAX_LENGTH} characters.`, 400);
    }
    const entry = { id, label: label || id };
    const models = action === 'add' ? [...current.models, entry] : current.models.map(model => model.id === id ? entry : model);
    return await save({ ...current, models });
  } catch (error) { return workspaceFailure(error); }
}
