export function isGeminiRateLimit(error: unknown) {
  return (typeof error === 'object' && error !== null && 'status' in error && error.status === 429)
    || /\b429\b|\bquota\b|RESOURCE_EXHAUSTED/i.test(String(error));
}
