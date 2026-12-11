import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, PATCH, PUT } from '@/app/api/admin/gemini/route';
import { initialGeminiModel, initialGeminiModels } from '@/lib/gemini-model-defaults.mjs';
import { platformGemini, type GeminiSettings } from '@/lib/gemini-settings';
import type { GeminiSettingsView } from '@/lib/gemini-models';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(), get: vi.fn(), eval: vi.fn(), client: vi.fn(), getModel: vi.fn(), generate: vi.fn(),
}));
vi.mock('@/lib/admin-auth', () => ({ verifyAdminToken: mocks.verify }));
vi.mock('@/lib/redis', () => ({ redis: { get: mocks.get, eval: mocks.eval } }));
vi.mock('@google/generative-ai', () => ({ GoogleGenerativeAI: class {
  constructor(key: string) { mocks.client(key); }
  getGenerativeModel = mocks.getModel;
} }));

const model = initialGeminiModel;
const key = 'fixture_gemini_key_for_settings';
const fallback = 'fixture_gemini_environment_key';
const endpoint = 'https://uni-desk.test/api/admin/gemini';

function update(body: object) {
  return PUT(new NextRequest(endpoint, {
    method: 'PUT', headers: { host: 'uni-desk.test', origin: 'https://uni-desk.test' },
    body: JSON.stringify({ model, ...body }),
  }));
}

function edit(body: object) {
  return PATCH(new NextRequest(endpoint, {
    method: 'PATCH', headers: { host: 'uni-desk.test', origin: 'https://uni-desk.test' },
    body: JSON.stringify(body),
  }));
}

async function settings() {
  return (await GET(new NextRequest(endpoint))).json() as Promise<GeminiSettingsView>;
}

beforeEach(() => {
  vi.resetAllMocks();
  let stored: Partial<GeminiSettings> | null = null;
  mocks.verify.mockResolvedValue(true);
  mocks.get.mockImplementation(async () => stored);
  mocks.eval.mockImplementation(async (_script, _keys, [revision, data]) => {
    if ((stored?.revision ?? '') !== revision) return 0;
    stored = JSON.parse(data);
    return 1;
  });
  mocks.getModel.mockReturnValue({ generateContent: mocks.generate });
  mocks.generate.mockResolvedValue({});
  vi.stubEnv('GEMINI_API_KEY', fallback);
  vi.stubEnv('GEMINI_SETTINGS_SECRET', 'synthetic-settings-secret-for-vitest');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('verifies a key without persisting it when testing the connection', async () => {
  const response = await update({ key, test: true });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(mocks.client).toHaveBeenCalledExactlyOnceWith(key);
  expect(mocks.getModel).toHaveBeenCalledExactlyOnceWith({ model }, { timeout: 8000 });
  expect(mocks.generate).toHaveBeenCalledOnce();
  expect(mocks.eval).not.toHaveBeenCalled();
});

it('keeps settings unchanged after provider verification fails', async () => {
  mocks.generate.mockRejectedValueOnce(new Error('Synthetic provider failure'));
  const response = await update({ key });

  expect(response.status).toBe(422);
  expect(await response.text()).not.toContain(key);
  expect(mocks.eval).not.toHaveBeenCalled();
});

it('keeps the verified key encrypted and falls back if the saved credential cannot be opened', async () => {
  const response = await update({ key });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ model, models: initialGeminiModels, revision: expect.any(String), keySource: 'admin', canSaveKey: true });
  expect(mocks.generate).toHaveBeenCalledBefore(mocks.eval);
  expect(mocks.eval).toHaveBeenCalledOnce();
  const [, [storageKey], [, data]] = mocks.eval.mock.calls[0];
  expect(storageKey).toBe('platform:gemini');
  const stored = JSON.parse(data);
  expect(stored).toEqual({ model, models: initialGeminiModels, revision: expect.any(String), credential: expect.any(String) });
  expect(stored.credential).not.toContain(key);

  expect(await settings()).toEqual({ model, models: initialGeminiModels, revision: stored.revision, keySource: 'admin', canSaveKey: true });
  expect(await platformGemini()).toMatchObject({ key, model });
  vi.stubEnv('GEMINI_SETTINGS_SECRET', 'different-synthetic-secret-for-vitest');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await platformGemini()).toMatchObject({ key: fallback, model });
  expect(mocks.client).toHaveBeenLastCalledWith(fallback);
});

it('manages models and the platform default together while retaining the existing saved key', async () => {
  const previousDefault = initialGeminiModels[1].id;
  mocks.get.mockResolvedValueOnce({ model: previousDefault, credential: 'encrypted-legacy-fixture' });
  expect((await settings()).model).toBe(previousDefault);
  mocks.get.mockResolvedValueOnce({ model: previousDefault, credential: 'encrypted-legacy-fixture' });
  const id = 'gemini-custom-fixture';
  const added = await edit({ action: 'add', id, label: 'Custom', revision: '' });
  expect(added.status).toBe(200);
  const { revision } = await added.json();
  expect((await update({ model: id, revision })).status).toBe(200);

  const configured = await settings();
  expect(configured.model).toBe(id);
  expect(configured.keySource).toBe('admin');
  expect((await edit({ action: 'remove', id, revision: configured.revision })).status).toBe(409);
  expect((await edit({ action: 'rename', id, label: 'New name', revision })).status).toBe(409);
  expect((await edit({ action: 'rename', id, label: 'New name', revision: configured.revision })).status).toBe(200);
  const renamed = await settings();
  expect(renamed.models).toContainEqual({ id, label: 'New name' });
  expect((await edit({ action: 'remove', id: previousDefault, revision: renamed.revision })).status).toBe(200);
  expect((await settings()).models).not.toContainEqual(expect.objectContaining({ id: previousDefault }));
  expect((await update({ model: previousDefault })).status).toBe(400);
});
