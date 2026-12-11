import type { GoogleGenerativeAI } from '@google/generative-ai';
import { expect, it, vi } from 'vitest';
import { defaultGeminiModel, geminiModelOrder } from '@/lib/gemini-models';
import { summarizeConversationHistory } from '@/lib/conversation-summary';
import type { SessionMessage } from '@/lib/types';

function message(role: SessionMessage['role'], text: string, kind?: 'summary') {
  return { role, text, kind, timestamp: '2026-12-04' };
}

function provider(tokens = 6_001) {
  const countTokens = vi.fn().mockResolvedValue({ totalTokens: tokens });
  const generateContent = vi.fn(async (input: string) => ({
    response: { text: () => Array.isArray(JSON.parse(input)) ? 'Notes from an earlier section.' : 'Combined conversation summary.' },
  }));
  const getGenerativeModel = vi.fn((_options: { systemInstruction: string }) => ({ countTokens, generateContent }));
  const client = { getGenerativeModel } as unknown as GoogleGenerativeAI;
  const summarize = (messages: Parameters<typeof summarizeConversationHistory>[1]) =>
    summarizeConversationHistory(client, messages, geminiModelOrder(defaultGeminiModel));
  return { countTokens, generateContent, getGenerativeModel, summarize };
}

it('reuses the latest saved summary and sends only later messages', async () => {
  const { summarize, generateContent, countTokens } = provider();
  const history = [message('guest', 'An older question.'), message('ai', 'First summary.', 'summary'),
    message('guest', 'Another older question.'), message('ai', 'Latest saved summary.', 'summary')];

  expect(await summarize(history)).toBe('Latest saved summary.');
  expect(generateContent).not.toHaveBeenCalled();

  await summarize([...history, message('admin', 'Check the official deadline.')]);
  const input = JSON.parse(generateContent.mock.calls[0][0]);
  expect(input).toEqual({
    earlierSummaries: ['Latest saved summary.'],
    messages: [{ role: 'admin', text: 'Check the official deadline.' }],
  });
  expect(countTokens).not.toHaveBeenCalled();
});

it('uses the measured token count to keep a borderline transcript in a single request', async () => {
  const { summarize, countTokens, generateContent } = provider(5_960);
  const text = 'Compare two admissions options. '.repeat(230);
  await summarize([message('guest', text)]);
  expect(countTokens).toHaveBeenCalledOnce();
  expect(generateContent).toHaveBeenCalledOnce();
  expect(JSON.parse(generateContent.mock.calls[0][0])).toEqual([{ role: 'guest', text }]);
});

it('folds an over-budget transcript into earlier notes and keeps the latest turns verbatim', async () => {
  const { summarize, countTokens, generateContent, getGenerativeModel } = provider();
  const earlier = Array.from({ length: 4 }, (_, index) => [
    message('guest', `Earlier question ${index}. ${'entry requirements '.repeat(120)}`),
    message('ai', `Earlier reply ${index}. ${'check official admissions '.repeat(80)}`),
  ]).flat();
  const latest = [message('guest', 'What is still open?'), message('admin', 'The deadline needs confirming.')];

  expect(await summarize([...earlier, ...latest])).toBe('Combined conversation summary.');

  const inputs = generateContent.mock.calls.map(([input]) => JSON.parse(input));
  expect(countTokens).toHaveBeenCalled();
  expect(inputs.length).toBeGreaterThan(1);
  expect(inputs.length).toBeLessThanOrEqual(4);
  expect(inputs.at(-1)).toEqual({
    earlierSummaries: Array(inputs.length - 1).fill('Notes from an earlier section.'),
    messages: latest.map(({ role, text }) => ({ role, text })),
  });
  const instruction = getGenerativeModel.mock.calls[0][0].systemInstruction;
  for (const [input] of generateContent.mock.calls) {
    expect(Buffer.byteLength(input) + Buffer.byteLength(instruction)).toBeLessThan(6_000);
  }
});
