import type { SessionMessage } from './types';

export function conversationSummaryTranscript(messages: readonly SessionMessage[]) {
  return JSON.stringify(messages.map(({ role, text, sources }) => ({
    role, text,
    ...(sources?.length ? { sourceKinds: [...new Set(sources.map(({ kind }) => kind))] } : {}),
  })));
}
