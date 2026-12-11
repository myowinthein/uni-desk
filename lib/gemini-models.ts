export type ModelId = string;
export type GeminiModel = { id: ModelId; label: string };
export type GeminiCatalog = { model: ModelId; models: readonly GeminiModel[] };
export type GeminiSettingsView = GeminiCatalog & {
  revision: string;
  keySource: 'admin' | 'environment' | 'none';
  canSaveKey: boolean;
};

export const GEMINI_MODEL_ID_MAX_LENGTH = 127;
export const GEMINI_MODEL_LABEL_MAX_LENGTH = 80;

export function isModelId(value: unknown): value is ModelId {
  return typeof value === 'string' && value.length <= GEMINI_MODEL_ID_MAX_LENGTH && /^gemini-[a-z0-9][a-z0-9.-]*$/.test(value);
}

export function isAvailableGeminiModel(value: unknown, models: readonly GeminiModel[]): value is ModelId {
  return typeof value === 'string' && models.some(({ id }) => id === value);
}

export function geminiModelOrder({ models, model }: GeminiCatalog, ...preferences: unknown[]) {
  const preferred = preferences.find((value): value is ModelId => isAvailableGeminiModel(value, models));
  // Keep the existing two-attempt budget as the catalog grows.
  return [...new Set([preferred ?? model, model, ...models.map(({ id }) => id)])].slice(0, 2);
}
