export function geminiKeyError(value: string) {
  const key = value.trim();
  if (key && !/^[a-zA-Z0-9_-]{20,140}$/.test(key)) return 'Paste a valid Gemini API key without spaces.';
}
