import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, PUT } from '@/app/api/admin/gemini/route';
import { MODELS } from '@/app/chat/constants';
import { platformGemini } from '@/lib/gemini-settings';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(), get: vi.fn(), set: vi.fn(), client: vi.fn(), getModel: vi.fn(), generate: vi.fn(),
}));
vi.mock('@/lib/admin-auth', () => ({ verifyAdminToken: mocks.verify }));
vi.mock('@/lib/redis', () => ({ redis: { get: mocks.get, set: mocks.set } }));
vi.mock('@google/generative-ai', () => ({ GoogleGenerativeAI: class {
  constructor(key: string) { mocks.client(key); }
  getGenerativeModel = mocks.getModel;
} }));

const model = MODELS[0];
const key = 'fixture_gemini_key_for_settings';
const fallback = 'fixture_gemini_environment_key';
const endpoint = 'https://uni-desk.test/api/admin/gemini';

function update(body: object) {
  return PUT(new NextRequest(endpoint, {
    method: 'PUT', headers: { host: 'uni-desk.test', origin: 'https://uni-desk.test' },
    body: JSON.stringify({ model, ...body }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verify.mockResolvedValue(true);
  mocks.get.mockResolvedValue(null);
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
  expect(mocks.set).not.toHaveBeenCalled();
});

it('keeps settings unchanged after provider verification fails', async () => {
  mocks.generate.mockRejectedValueOnce(new Error('Synthetic provider failure'));
  const response = await update({ key });

  expect(response.status).toBe(422);
  expect(await response.text()).not.toContain(key);
  expect(mocks.set).not.toHaveBeenCalled();
});

it('keeps the verified key encrypted and falls back if the saved credential cannot be opened', async () => {
  const response = await update({ key });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ model, keySource: 'admin', canSaveKey: true });
  expect(mocks.generate).toHaveBeenCalledBefore(mocks.set);
  expect(mocks.set).toHaveBeenCalledOnce();
  const [storageKey, stored] = mocks.set.mock.calls[0];
  expect(storageKey).toBe('platform:gemini');
  expect(stored).toEqual({ model, credential: expect.any(String) });
  expect(stored.credential).not.toContain(key);

  mocks.get.mockResolvedValue(stored);
  expect(await (await GET(new NextRequest(endpoint))).json()).toEqual({ model, keySource: 'admin', canSaveKey: true });
  expect(await platformGemini()).toMatchObject({ key, model });
  vi.stubEnv('GEMINI_SETTINGS_SECRET', 'different-synthetic-secret-for-vitest');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await platformGemini()).toMatchObject({ key: fallback, model });
  expect(mocks.client).toHaveBeenLastCalledWith(fallback);
});
