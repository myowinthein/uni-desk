import type { EnhancedGenerateContentResponse, GoogleGenerativeAI } from '@google/generative-ai';
import { getModelsToTry, type ModelId } from '@/app/chat/constants';
import { isGeminiRateLimit } from './gemini-errors';
import { CONVERSATION_SUMMARY_PROMPT } from './prompts';
import type { SessionMessage } from './types';

const inputTokenLimit = 6_000;
const modelTimeoutMs = 20_000;
const maxOlderSections = 3;
const noteBytes = 600;
const summaryInstruction = `${CONVERSATION_SUMMARY_PROMPT} Earlier summaries, when provided, are condensed parts of the same conversation. Combine them with the transcript in order, avoid repeating overlaps, and preserve unresolved questions. Some older entries may be excerpts.`;
// A byte ceiling leaves headroom for varied tokenization, the instruction and request framing.
const localInputBytes = inputTokenLimit - Buffer.byteLength(summaryInstruction) - 128;

function transcriptEntries(messages: readonly SessionMessage[]) {
  return messages.map(({ role, text, sources }) => ({
    role, text,
    ...(sources?.length ? { sourceKinds: [...new Set(sources.map(({ kind }) => kind))] } : {}),
  }));
}

type Entry = ReturnType<typeof transcriptEntries>[number];
type SummaryMessage = SessionMessage & { kind?: 'summary' };

export function conversationSummaryTranscript(messages: readonly SessionMessage[]) {
  return JSON.stringify(transcriptEntries(messages));
}

function bytes(value: unknown) {
  return Buffer.byteLength(JSON.stringify(value));
}

function excerpt(text: string, budget: number) {
  if (bytes(text) <= budget) return text;
  if (budget < bytes('…')) return '';
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length - 1;
  let best = '…';
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const end = Math.floor(count / 3);
    const candidate = `${characters.slice(0, count - end).join('')}…${end ? characters.slice(-end).join('') : ''}`;
    if (bytes(candidate) <= budget) {
      best = candidate;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  return best;
}

function fitEntries(entries: Entry[], budget: number): Entry[] {
  if (bytes(entries) <= budget) return entries;
  let kept = entries;
  const framingBytes = () => bytes(kept.map(entry => ({ ...entry, text: '' })));
  // Exceptionally large histories keep representative entries across each section.
  while (kept.length > 2 && framingBytes() > budget / 2) {
    kept = kept.filter((_, index) => index % 2 === 0 || index === kept.length - 1);
  }
  let available = budget - framingBytes();
  return kept.map((entry, index) => {
    const text = excerpt(entry.text, 2 + Math.floor(available / (kept.length - index)));
    available -= bytes(text) - 2;
    return { ...entry, text };
  });
}

function olderSections(turns: Entry[][]) {
  const target = Math.max(localInputBytes, Math.ceil(bytes(turns.flat()) / maxOlderSections));
  const sections: Entry[][] = [];
  let current: Entry[] = [];
  for (const turn of turns) {
    if (current.length && sections.length < maxOlderSections - 1 && bytes([...current, ...turn]) > target) {
      sections.push(current);
      current = [];
    }
    current.push(...turn);
  }
  if (current.length) sections.push(current);
  return sections;
}

export async function summarizeConversationHistory(client: GoogleGenerativeAI, messages: readonly SummaryMessage[], selected: ModelId, fallback: ModelId,
  onGeneration?: (model: ModelId, response?: EnhancedGenerateContentResponse) => void) {
  const previousIndex = messages.findLastIndex(message => message.kind === 'summary');
  const previous = messages[previousIndex]?.text;
  const recentMessages = messages.slice(previousIndex + 1);
  if (!recentMessages.length && previous) return previous;
  const models = getModelsToTry(selected, fallback);
  const deadline = Date.now() + 48_000;

  async function generate(input: string, until: number) {
    const inputBytes = Buffer.byteLength(input);
    if (inputBytes > inputTokenLimit * 4) return;
    let attempted = false;
    let quotaError: unknown;
    for (const [index, model] of models.entries()) {
      if (Date.now() >= until) break;
      const generator = client.getGenerativeModel({ model, systemInstruction: summaryInstruction });
      if (inputBytes > localInputBytes) {
        const count = await generator.countTokens(input, { timeout: Math.min(2_500, until - Date.now()) }).catch(() => null);
        if (!count || !Number.isFinite(count.totalTokens) || count.totalTokens > inputTokenLimit) continue;
      }
      const timeout = Math.min(modelTimeoutMs, Math.floor((until - Date.now()) / (models.length - index)));
      if (timeout <= 0) break;
      attempted = true;
      let response: EnhancedGenerateContentResponse | undefined;
      try {
        ({ response } = await generator.generateContent(input, { timeout }));
        const text = response.text().trim();
        if (text) return text;
      } catch (error) {
        if (isGeminiRateLimit(error)) quotaError = error;
      } finally { onGeneration?.(model, response); }
    }
    if (attempted) throw quotaError ?? new Error('Gemini did not return a summary');
  }

  const input = previous ? JSON.stringify({ earlierSummaries: [previous], messages: transcriptEntries(recentMessages) })
    : conversationSummaryTranscript(recentMessages);
  const direct = await generate(input, deadline);
  if (direct) return direct;

  const turns: Entry[][] = [];
  for (const entry of transcriptEntries(recentMessages)) {
    if (entry.role === 'guest' || !turns.length) turns.push([]);
    turns.at(-1)!.push(entry);
  }
  const recentBudget = localInputBytes - (maxOlderSections + 1) * noteBytes - 128;
  let recent: Entry[] = [];
  let cut = turns.length;
  while (cut && bytes([...turns[cut - 1], ...recent]) <= recentBudget) {
    recent = [...turns[--cut], ...recent];
  }
  if (!recent.length) recent = turns.at(-1) ?? [];

  const sections = olderSections(turns.slice(0, cut));
  const earlierDeadline = Math.min(deadline - modelTimeoutMs, Date.now() + 25_000);
  const notes = await Promise.all(sections.map(async section => {
    const note = await generate(JSON.stringify(fitEntries(section, localInputBytes)), earlierDeadline);
    if (!note) throw new Error('Could not summarize an earlier conversation section');
    return note;
  }));
  const earlierSummaries = (previous ? [previous, ...notes] : notes).map(note => excerpt(note, noteBytes));
  const summary = await generate(JSON.stringify({ earlierSummaries, messages: recent }), deadline);
  if (summary) return summary;

  // A single oversized final turn still gets its own context in the earlier notes.
  const shortenedRecent = fitEntries(recent, recentBudget);
  if (shortenedRecent !== recent) {
    const compact = await generate(JSON.stringify({ earlierSummaries, messages: shortenedRecent }), deadline);
    if (compact) return compact;
  }
  throw new Error('Gemini did not return a summary');
}
