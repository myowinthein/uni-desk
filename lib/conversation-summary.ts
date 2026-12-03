import type { SessionMessage } from './types';

export const SUMMARY_MODEL_TIMEOUT_MS = 20_000;

export function conversationSummaryTranscript(messages: readonly SessionMessage[]) {
  return JSON.stringify(messages.map(({ role, text, sources }) => ({
    role, text,
    ...(sources?.length ? { sourceKinds: [...new Set(sources.map(({ kind }) => kind))] } : {}),
  })));
}
