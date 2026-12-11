// The first entry is used when there is no valid platform override.
const modelIds = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'] as const satisfies readonly [string, ...string[]];

export const geminiModels = modelIds.map(id => ({ id, label: id }));
export const defaultGeminiModel = modelIds[0];
export type ModelId = string;

export function isAvailableGeminiModel(value: unknown): value is ModelId {
  return geminiModels.some(({ id }) => id === value);
}

export function geminiModelOrder(platform: ModelId, ...preferences: unknown[]) {
  const preferred = preferences.find(isAvailableGeminiModel);
  // Try a preferred model, then fall back to the platform default or the next model.
  return [...new Set([preferred ?? platform, platform, ...modelIds])].slice(0, 2);
}
