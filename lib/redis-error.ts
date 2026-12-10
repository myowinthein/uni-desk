export type RedisIssue = 'temporary' | 'busy' | 'capacity' | 'configuration' | 'size' | 'command';

export class RedisServiceError extends Error {
  constructor(readonly issue: RedisIssue, readonly outcomeUnknown = false) {
    super('Redis operation failed');
  }
}

export function classifyRedisError(error: unknown, write: boolean) {
  if (error instanceof RedisServiceError) return error;
  // The SDK can append the original command body to errors. Use known prefixes and discard the rest.
  const message = error instanceof Error ? error.message.split(', command was:', 1)[0].replace(/^Command failed:\s*/i, '') : '';
  if (/^(?:ERR\s+)?(?:max (?:request|single record|key) size exceeded)/i.test(message)) return new RedisServiceError('size');
  if (/^(?:ERR\s+)?(?:DB capacity quota exceeded|max requests limit exceeded|(?:monthly |daily )?budget limit exceeded)/i.test(message)) {
    return new RedisServiceError('capacity');
  }
  if (/^(?:ERR\s+)?(?:too many requests|rate limit|max concurrent connections exceeded|BUSY\b)/i.test(message)) return new RedisServiceError('busy');
  if (/^(?:ERR\s+)?(?:WRONGPASS|NOAUTH|NOPERM|unauthorized|forbidden|invalid (?:auth )?token|read.only token)/i.test(message)) {
    return new RedisServiceError('configuration');
  }
  if (/^(?:ERR\s+)?(?:LOADING\b|TRYAGAIN\b|service unavailable|internal server error|bad gateway|gateway timeout)/i.test(message)
    || error instanceof TypeError || (error instanceof Error && ['AbortError', 'TimeoutError', 'UpstashJSONParseError'].includes(error.name))) {
    return new RedisServiceError('temporary', write);
  }
  return new RedisServiceError('command', write);
}
