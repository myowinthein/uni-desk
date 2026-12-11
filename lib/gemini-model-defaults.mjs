// Used when a deployment has not saved its model catalog yet.
export const initialGeminiModels = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
  .map(id => ({ id, label: id }));

export const initialGeminiModel = initialGeminiModels[0].id;
