import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, PUT } from '@/app/api/admin/gemini/route';
import { GET as getDefault, PUT as putDefault } from '@/app/api/admin/gemini/model/route';
import { defaultGeminiModel, geminiModels } from '@/lib/gemini-models';
import { encryptGeminiKey, platformGemini, type GeminiSettings, type GeminiSettingsView } from '@/lib/gemini-settings';
import { WorkspaceDatabaseError } from '@/lib/workspace/database-error.mjs';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(), get: vi.fn(), eval: vi.fn(), query: vi.fn(), client: vi.fn(), getModel: vi.fn(), generate: vi.fn(),
}));
vi.mock('@/lib/admin-auth', () => ({ verifyAdminToken: mocks.verify }));
vi.mock('@/lib/redis', () => ({ redis: { get: mocks.get, eval: mocks.eval } }));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: mocks.query }) }));
vi.mock('@google/generative-ai', () => ({ GoogleGenerativeAI: class {
  constructor(key: string) { mocks.client(key); }
  getGenerativeModel = mocks.getModel;
} }));

const key = 'fixture_gemini_key_for_settings';
const fallback = 'fixture_gemini_environment_key';
const endpoint = 'https://uni-desk.test/api/admin/gemini';
const modelEndpoint = endpoint + '/model';
const alternativeModel = geminiModels[1]?.id ?? defaultGeminiModel;

function update(body: object) {
  return PUT(new NextRequest(endpoint, {
    method: 'PUT', headers: { host: 'uni-desk.test', origin: 'https://uni-desk.test' },
    body: JSON.stringify(body),
  }));
}

async function settings() {
  return (await GET(new NextRequest(endpoint))).json() as Promise<GeminiSettingsView>;
}

function updateDefault(model: unknown, origin = 'https://uni-desk.test') {
  return putDefault(new NextRequest(modelEndpoint, {
    method: 'PUT', headers: { host: 'uni-desk.test', origin }, body: JSON.stringify({ model }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  let stored: Partial<GeminiSettings> | null = null;
  let savedModel: string | null = null;
  mocks.verify.mockResolvedValue(true);
  mocks.get.mockImplementation(async () => stored);
  mocks.eval.mockImplementation(async (_script, _keys, [revision, data]) => {
    if ((stored?.revision ?? '') !== revision) return 0;
    stored = JSON.parse(data);
    return 1;
  });
  mocks.query.mockImplementation(async (_sql, values) => {
    if (values) savedModel = values[0];
    return { rows: [{ model_id: savedModel }] };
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
  expect(mocks.getModel).toHaveBeenCalledExactlyOnceWith({ model: defaultGeminiModel }, { timeout: 8000 });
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
  expect(await response.json()).toEqual({ revision: expect.any(String), keySource: 'admin', canSaveKey: true });
  expect(mocks.generate).toHaveBeenCalledBefore(mocks.eval);
  expect(mocks.eval).toHaveBeenCalledOnce();
  const [, [storageKey], [, data]] = mocks.eval.mock.calls[0];
  expect(storageKey).toBe('platform:gemini');
  const stored = JSON.parse(data);
  expect(stored).toEqual({ revision: expect.any(String), credential: expect.any(String) });
  expect(stored.credential).not.toContain(key);

  expect(await settings()).toEqual({ revision: stored.revision, keySource: 'admin', canSaveKey: true });
  expect(await platformGemini()).toMatchObject({ key });
  vi.stubEnv('GEMINI_SETTINGS_SECRET', 'different-synthetic-secret-for-vitest');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await platformGemini()).toMatchObject({ key: fallback });
  expect(mocks.client).toHaveBeenLastCalledWith(fallback);
});

it('verifies the existing encrypted key with the source default when Redis contains a legacy catalog', async () => {
  const legacyModel = 'gemini-legacy-fixture';
  mocks.get.mockResolvedValueOnce({
    model: legacyModel,
    models: [{ id: legacyModel, label: 'Legacy model' }],
    credential: encryptGeminiKey(key),
  });

  expect((await update({ test: true, model: legacyModel })).status).toBe(200);
  expect(mocks.client).toHaveBeenCalledExactlyOnceWith(key);
  expect(mocks.getModel).toHaveBeenCalledExactlyOnceWith({ model: defaultGeminiModel }, { timeout: 8000 });
  expect((await update({ model: legacyModel })).status).toBe(400);
  expect(mocks.eval).not.toHaveBeenCalled();
});

it('saves the selected PostgreSQL default independently of the API key and uses it for connection checks', async () => {
  const saved = await updateDefault(alternativeModel);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual({ preferred: alternativeModel, model: alternativeModel });
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.eval).not.toHaveBeenCalled();

  const reread = await getDefault(new NextRequest(modelEndpoint));
  expect(await reread.json()).toEqual({ preferred: alternativeModel, model: alternativeModel });
  expect((await update({ test: true })).status).toBe(200);
  expect(mocks.getModel).toHaveBeenCalledExactlyOnceWith({
    model: 'gemini-helium', generationConfig: { thinkingConfig: { thinkingLevel: 'minimal' } },
  }, { timeout: 8000 });

  const reset = await updateDefault(null);
  expect(await reset.json()).toEqual({ preferred: null, model: defaultGeminiModel });
  expect(mocks.eval).not.toHaveBeenCalled();
});

it('reads a saved Flash 3.8 platform preference as Helium', async () => {
  mocks.query.mockResolvedValueOnce({ rows: [{ model_id: 'gemini-3.8-flash' }] });

  const response = await getDefault(new NextRequest(modelEndpoint));
  expect(await response.json()).toEqual({ preferred: 'gemini-helium', model: 'gemini-helium' });
  expect((await updateDefault('gemini-3.8-flash')).status).toBe(400);
  expect(mocks.query).toHaveBeenCalledOnce();
});

it('protects platform default writes and accepts only models listed in source', async () => {
  mocks.verify.mockResolvedValueOnce(false);
  expect((await updateDefault(alternativeModel)).status).toBe(401);
  expect((await updateDefault(alternativeModel, 'https://other.example')).status).toBe(403);
  expect((await updateDefault('gemini-retired-fixture')).status).toBe(400);
  expect(mocks.query).not.toHaveBeenCalled();
});

it('uses the source default before the model migration or after a previously saved model is retired', async () => {
  const missingTable = new WorkspaceDatabaseError('unavailable', '42P01');
  mocks.query.mockResolvedValueOnce({ rows: [{ model_id: 'gemini-retired-fixture' }] })
    .mockRejectedValueOnce(missingTable).mockRejectedValueOnce(missingTable);

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await getDefault(new NextRequest(modelEndpoint));
    expect(await response.json()).toEqual({ preferred: null, model: defaultGeminiModel });
  }
  expect((await updateDefault(alternativeModel)).status).toBe(503);
});
