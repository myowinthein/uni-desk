import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL, MODELS } from '@/app/chat/constants';
import { formatAnswerSourceTitle } from '@/lib/answer-sources';
import { WorkspaceSourceSearchError } from '@/lib/workspace/error';
import { generateWorkspaceAnswer } from '@/lib/workspace/answer';
import { recordWorkspaceGeneration } from '@/lib/workspace/gemini-usage';
import type { WorkspaceMessage } from '@/lib/workspace/contracts';

const { searchRows, generate, getModel, workspaceModel } = vi.hoisted(() => ({
  searchRows: vi.fn(), generate: vi.fn(), getModel: vi.fn(), workspaceModel: vi.fn(),
}));
vi.mock('@/lib/workspace/sources', () => ({ searchWorkspaceRows: searchRows }));
vi.mock('@/lib/workspace/model', () => ({ workspaceModel }));
vi.mock('@/lib/workspace/gemini-usage', () => ({ recordWorkspaceGeneration: vi.fn() }));
vi.mock('@/lib/gemini-settings', () => ({
  platformGemini: async () => ({ client: { getGenerativeModel: getModel }, model: DEFAULT_MODEL }),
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
  getModel.mockReturnValue({ generateContent: generate });
  workspaceModel.mockResolvedValue(null);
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
  expect(response).toEqual({ text: 'Which university or program do you mean?', sources: [], replyModel: DEFAULT_MODEL });
});

it('asks the student to retry a saved question when keyword search has no evidence during a Vector outage', async () => {
  searchRows.mockResolvedValueOnce({ rows: [], institutions: ['York University'], omittedInstitutions: [], vectorLimited: true });

  await expect(generateWorkspaceAnswer(owner, question, messages)).rejects.toBeInstanceOf(WorkspaceSourceSearchError);
  expect(generate).not.toHaveBeenCalled();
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
  expect(response.sources).toMatchObject([{ id: 'S1', title: 'Bristol University · fees.csv · Data row 1' }]);
});

it('displays the same data row for saved and newly generated spreadsheet citations', () => {
  const result = 'Courses.xlsx · Admissions · Data row 26';
  expect(formatAnswerSourceTitle({ kind: 'row', title: 'Courses.xlsx · Admissions · Row 27' })).toBe(result);
  expect(formatAnswerSourceTitle({ kind: 'row', title: result })).toBe(result);
  expect(formatAnswerSourceTitle({ kind: 'website', title: 'Campus map · Row 27' })).toBe('Campus map · Row 27');
});

it('attributes a reply using the workspace default to its configured Gemini model', async () => {
  const configuredModel = MODELS[1];
  workspaceModel.mockResolvedValue(configuredModel);
  generate.mockResolvedValue({ response: { text: () => '{"status":"clarify","claims":[]}' } });

  const answer = await generateWorkspaceAnswer(owner, question, messages, null);

  expect(getModel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: configuredModel }), expect.anything());
  expect(answer.replyModel).toBe(configuredModel);
});

it('attributes a fallback reply to the model that answered and tracks both attempts', async () => {
  const alternative = MODELS[1];
  const response = { text: () => '{"status":"clarify","claims":[]}', usageMetadata: { totalTokenCount: 74 } };
  generate.mockRejectedValueOnce(new Error('Model unavailable')).mockResolvedValueOnce({ response });

  const answer = await generateWorkspaceAnswer(owner, question, messages);

  expect(answer.replyModel).toBe(alternative);
  expect(recordWorkspaceGeneration).toHaveBeenNthCalledWith(1, owner, 'reply', DEFAULT_MODEL, undefined);
  expect(recordWorkspaceGeneration).toHaveBeenNthCalledWith(2, owner, 'reply', alternative, response);
});

it('attaches the PDF page used to answer a deadline question', async () => {
  searchRows.mockResolvedValue({
    institutions: ['Northbridge Institute'], omittedInstitutions: [],
    rows: [
      { title: 'Prospectus.pdf · Page 1', excerpt: 'Annual tuition: GBP 18,500', institution: 'Northbridge Institute', page: true },
      { title: 'Prospectus.pdf · Page 2', excerpt: 'Scholarships close 30 April 2027.', institution: 'Northbridge Institute', page: true },
    ],
  });
  generate.mockResolvedValue({ response: { text: () => JSON.stringify({
    status: 'answered', claims: [{ text: 'The scholarship deadline is 30 April 2027.', sourceIds: ['S2'] }],
  }) } });

  const answer = await generateWorkspaceAnswer(owner, 'When is the Northbridge Institute scholarship deadline?', []);

  expect(answer.text).toContain('30 April 2027. [S2]');
  expect(answer.sources).toMatchObject([{ kind: 'page', title: 'Prospectus.pdf · Page 2' }]);
});

it('cites the saved website URL for the excerpt used in a student answer', async () => {
  const sourceUrl = 'https://www.ox.ac.uk/admissions/undergraduate/fees-and-funding';
  searchRows.mockResolvedValue({
    institutions: ['University of Oxford'], omittedInstitutions: [],
    rows: [{ title: 'Oxford funding', excerpt: 'Apply for the bursary by 30 April.', sourceUrl }],
  });
  generate.mockResolvedValue({ response: { text: () => JSON.stringify({
    status: 'answered', claims: [{ text: 'The bursary deadline is 30 April.', sourceIds: ['S1'] }],
  }) } });
  const result = await generateWorkspaceAnswer(owner, 'When is the Oxford bursary deadline?', []);
  expect(result.text).toContain('30 April. [S1]');
  expect(result.sources).toMatchObject([{ id: 'S1', kind: 'website', title: 'Oxford funding', sourceUrl }]);
});
