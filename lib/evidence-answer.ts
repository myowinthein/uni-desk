import { SchemaType, type GenerationConfig } from '@google/generative-ai';
import type { AnswerEvidence } from './types';

export const evidenceAnswerConfig: GenerationConfig = {
  responseMimeType: 'application/json',
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      status: {
        type: SchemaType.STRING,
        format: 'enum',
        enum: ['answered', 'partial', 'unavailable', 'clarify', 'off_topic', 'greeting', 'outside_sample'],
      },
      claims: {
        type: SchemaType.ARRAY,
        items: {
          type: SchemaType.OBJECT,
          properties: {
            text: { type: SchemaType.STRING },
            sourceIds: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
          },
          required: ['text', 'sourceIds'],
        },
      },
      missing: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
      title: { type: SchemaType.STRING },
    },
    required: ['status', 'claims'],
  },
};

export const NO_VERIFIED_DETAILS = 'I couldn’t verify that from the available sources.';
export const CLARIFY_PROGRAM = 'Which university or program do you mean?';
export const EDUCATION_ONLY = 'I can help with university programs, fees, scholarships, and admissions.';

export function readEvidenceAnswer(raw: string, evidence: AnswerEvidence[], { requireComplete = false } = {}): { text: string; sources: AnswerEvidence[]; title?: string } | null {
  let output: { status?: unknown; claims?: unknown; missing?: unknown; title?: unknown } | null;
  try {
    output = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(output?.claims) || (requireComplete && output.status !== 'answered')) return null;
  const missing = Array.isArray(output.missing)
    ? output.missing.filter((detail): detail is string => typeof detail === 'string'
      && /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} '&’().-]{0,99}$/u.test(detail)).slice(0, 4)
    : [];
  const unverified = missing.length
    ? `I couldn’t verify ${new Intl.ListFormat('en').format([...new Set(missing)])} from these sources.`
    : NO_VERIFIED_DETAILS;

  const ids = new Set(evidence.map(({ id }) => id));
  const cited = new Set<string>();
  const lines: string[] = [];
  if (output.status === 'answered' || output.status === 'partial') {
    for (const claim of output.claims) {
      const text = typeof claim?.text === 'string' ? claim.text.trim().replace(/\s+/g, ' ') : '';
      const refs: unknown = claim?.sourceIds;
      if (!text || /\[\s*S\d+\s*\]/i.test(text)) continue;
      if (!Array.isArray(refs) || !refs.length || !refs.every(id => typeof id === 'string' && ids.has(id))) continue;
      const unique = [...new Set<string>(refs)];
      unique.forEach(id => cited.add(id));
      lines.push(`${text} ${unique.map(id => `[${id}]`).join(' ')}`);
    }
  }
  const sources = evidence.filter(({ id }) => cited.has(id));
  if (requireComplete && (!lines.length || missing.length || lines.length !== output.claims.length)) return null;
  if (!lines.length) {
    if (output.status === 'outside_sample' && evidence.some(({ kind }) => kind === 'sample')) {
      return { text: 'Cedarbridge is a fictional campus. Start a new chat to look up a real university.', sources };
    }
    return {
      text: output.status === 'clarify' ? CLARIFY_PROGRAM
        : output.status === 'greeting' ? 'Hi! What would you like to know about universities or admissions?'
        : output.status === 'off_topic' ? EDUCATION_ONLY : unverified,
      sources,
    };
  }
  const answer = lines.length === 1 ? lines[0] : lines.map(line => `- ${line}`).join('\n');
  const partial = output.status === 'partial' || missing.length > 0 || lines.length < output.claims.length;
  const omitted = missing.length ? unverified : 'I couldn’t verify the remaining details from these sources.';
  return {
    text: partial ? `${answer}\n\n${omitted}` : answer,
    sources,
    ...(typeof output.title === 'string' ? { title: output.title } : {}),
  };
}
