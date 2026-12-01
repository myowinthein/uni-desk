import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { resolveModel, type ModelId } from '@/app/chat/constants';
import { redis } from '@/lib/redis';

const settingsKey = 'platform:gemini';

export type GeminiSettings = { model: ModelId; credential?: string };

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
  const state = await redis.get<GeminiSettings>(settingsKey);
  return { model: resolveModel(state?.model), credential: state?.credential };
}

export async function writeGeminiSettings(settings: GeminiSettings) {
  await redis.set(settingsKey, settings);
}

export async function platformGemini() {
  const settings = await readGeminiSettings();
  let key = process.env.GEMINI_API_KEY;
  if (settings.credential) {
    try {
      key = decryptGeminiKey(settings.credential);
    } catch {
      console.error('Could not open the saved Gemini key');
    }
  }
  return { key, model: settings.model, client: key ? new GoogleGenerativeAI(key) : null };
}
