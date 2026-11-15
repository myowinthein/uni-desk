export { type SessionRow } from '@/lib/types';

export const MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
] as const;

export type ModelId = (typeof MODELS)[number];
export const DEFAULT_MODEL: ModelId = 'gemini-3.5-flash-lite';

export function resolveModel(candidate: unknown): ModelId {
  return typeof candidate === 'string' && (MODELS as readonly string[]).includes(candidate)
    ? (candidate as ModelId)
    : DEFAULT_MODEL;
}

export function getModelsToTry(preferred: ModelId): ModelId[] {
  return [preferred, ...MODELS.filter((model) => model !== preferred)];
}
