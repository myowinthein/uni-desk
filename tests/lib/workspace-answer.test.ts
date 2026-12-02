import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL } from '@/app/chat/constants';
import { generateWorkspaceAnswer } from '@/lib/workspace/answer';
import type { WorkspaceMessage } from '@/lib/workspace/contracts';

const { searchRows, generate } = vi.hoisted(() => ({ searchRows: vi.fn(), generate: vi.fn() }));
vi.mock('@/lib/workspace/sources', () => ({ searchWorkspaceRows: searchRows }));
vi.mock('@/lib/workspace/model', () => ({ workspaceModel: async () => null }));
vi.mock('@/lib/gemini-settings', () => ({
  platformGemini: async () => ({ client: { getGenerativeModel: () => ({ generateContent: generate }) }, model: DEFAULT_MODEL }),
}));

const owner = 'education-workspace';
const topic = 'Compare Computer Science at Bristol University and York University';
const question = 'How much is it?';
const messages: WorkspaceMessage[] = [
  { id: 'previous', role: 'guest', text: topic, timestamp: '2026-12-02T00:00:00Z' },
  { id: 'current', role: 'guest', text: question, timestamp: '2026-12-02T00:01:00Z' },
];

beforeEach(() => {
  vi.resetAllMocks();
  searchRows.mockResolvedValue({
    institutions: ['Bristol University', 'York University'],
    omittedInstitutions: [],
    rows: [{ title: 'Bristol University · fees.csv · Row 2', excerpt: 'Tuition: £9,000', institution: 'Bristol University' }],
  });
});

it('retrieves both institutions from the preceding question and supports an ambiguity response', async () => {
  generate.mockResolvedValue({ response: { text: () => '{"status":"clarify","claims":[]}' } });

  const response = await generateWorkspaceAnswer(owner, question, messages);

  expect(searchRows).toHaveBeenCalledExactlyOnceWith(owner, question, [messages[0]], false);
  expect(response).toEqual({ text: 'Which university or program do you mean?', sources: [] });
});

it('keeps sourced figures and identifies the missing institution in a partial comparison', async () => {
  generate.mockResolvedValue({ response: { text: () => JSON.stringify({
    status: 'partial',
    claims: [
      { text: 'Bristol lists tuition at £9,000.', sourceIds: ['S1'] },
      { text: 'York lists tuition at £10,000.', sourceIds: ['S2'] },
    ],
    missing: ['York University tuition'],
  }) } });

  const response = await generateWorkspaceAnswer(owner, topic, [messages[0]]);

  expect(response.text).toBe('Bristol lists tuition at £9,000. [S1]\n\nI couldn’t verify York University tuition from these sources.');
  expect(response.sources).toMatchObject([{ id: 'S1', title: 'Bristol University · fees.csv · Row 2' }]);
});
