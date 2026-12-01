export { type SessionRow } from '@/lib/types';

export const MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
] as const;

export type ModelId = (typeof MODELS)[number];
export const DEFAULT_MODEL: ModelId = 'gemini-3.5-flash-lite';

export function isModel(candidate: unknown): candidate is ModelId {
  return typeof candidate === 'string' && (MODELS as readonly string[]).includes(candidate);
}

export function resolveModel(candidate: unknown): ModelId {
  return isModel(candidate) ? candidate : DEFAULT_MODEL;
}

export function getModelsToTry(preferred: ModelId, fallback?: ModelId): ModelId[] {
  return [...new Set([preferred, ...(fallback ? [fallback] : []), ...MODELS])];
}
