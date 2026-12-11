import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { redis } from '@/lib/redis';

const settingsKey = 'platform:gemini';

export type GeminiSettings = { credential?: string; revision: string };
export type GeminiSettingsView = {
  revision: string;
  keySource: 'admin' | 'environment' | 'none';
  canSaveKey: boolean;
};

function encryptionKey() {
  const secret = process.env.GEMINI_SETTINGS_SECRET;
  if (!secret || secret.length < 32) throw new Error('Gemini key encryption is unavailable');
  return createHash('sha256').update(secret).digest();
}

export function encryptGeminiKey(key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const content = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), content].map((part) => part.toString('base64url')).join('.');
}

function decryptGeminiKey(credential: string) {
  const [iv, tag, content] = credential.split('.').map((part) => Buffer.from(part, 'base64url'));
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(content), cipher.final()]).toString('utf8');
}

export async function readGeminiSettings(): Promise<GeminiSettings> {
  const state = await redis.get<Partial<GeminiSettings>>(settingsKey);
  return { credential: state?.credential, revision: state?.revision ?? '' };
}

export async function writeGeminiSettings({ credential, revision }: GeminiSettings) {
  const next = { credential, revision: randomUUID() };
  const written = await redis.eval<[string, string], number>(
    `local current = redis.call('GET', KEYS[1])
     local revision = current and cjson.decode(current).revision or ''
     if revision ~= ARGV[1] then return 0 end
     redis.call('SET', KEYS[1], ARGV[2])
     return 1`,
    [settingsKey], [revision, JSON.stringify(next)],
  );
  return written === 1 ? next : null;
}

export async function platformGemini(current?: GeminiSettings) {
  const settings = current ?? await readGeminiSettings();
  let key = process.env.GEMINI_API_KEY;
  if (settings.credential) {
    try {
      key = decryptGeminiKey(settings.credential);
    } catch {
      console.error('Could not open the saved Gemini key');
    }
  }
  return { key, client: key ? new GoogleGenerativeAI(key) : null };
}
