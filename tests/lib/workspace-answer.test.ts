import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultGeminiModel, geminiModels } from '@/lib/gemini-models';
import { formatAnswerSourceTitle } from '@/lib/answer-sources';
import { WorkspaceSourceSearchError } from '@/lib/workspace/error';
import { generateWorkspaceAnswer } from '@/lib/workspace/answer';
import { recordWorkspaceGeneration } from '@/lib/workspace/gemini-usage';
import type { WorkspaceMessage } from '@/lib/workspace/contracts';

const { searchRows, generate, getModel, workspaceModelState, platformGemini } = vi.hoisted(() => ({
  searchRows: vi.fn(), generate: vi.fn(), getModel: vi.fn(), workspaceModelState: vi.fn(), platformGemini: vi.fn(),
}));
const { query, hmget, evalRedis } = vi.hoisted(() => ({ query: vi.fn(), hmget: vi.fn(), evalRedis: vi.fn() }));
vi.mock('@upstash/redis', () => ({ Redis: class { hmget = hmget; eval = evalRedis; } }));
vi.mock('@/lib/workspace/db', () => ({
  workspacePool: () => ({ query }),
  workspaceTransaction: (work: (client: { query: typeof query }) => unknown) => work({ query }),
}));
vi.mock('@/lib/workspace/sources', () => ({ searchWorkspaceRows: searchRows }));
vi.mock('@/lib/workspace/model', () => ({ workspaceModelState }));
vi.mock('@/lib/workspace/gemini-usage', () => ({ recordWorkspaceGeneration: vi.fn() }));
vi.mock('@/lib/gemini-settings', () => ({ platformGemini }));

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
  platformGemini.mockResolvedValue({ client: { getGenerativeModel: getModel } });
  workspaceModelState.mockResolvedValue({ preferred: null, platform: defaultGeminiModel });
  searchRows.mockResolvedValue({
    institutions: ['Bristol University', 'York University'],
    omittedInstitutions: [],
    rows: [{ title: 'Bristol University · fees.csv · Row 2', excerpt: 'Tuition: £9,000', institution: 'Bristol University' }],
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('retrieves both institutions from the preceding question and supports an ambiguity response', async () => {
  generate.mockResolvedValue({ response: { text: () => '{"status":"clarify","claims":[]}' } });

  const response = await generateWorkspaceAnswer(owner, question, messages);

  expect(searchRows).toHaveBeenCalledExactlyOnceWith(owner, question, [messages[0]], false);
  expect(response).toEqual({ text: 'Which university or program do you mean?', sources: [], replyModel: defaultGeminiModel });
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
  const configuredModel = geminiModels[1]?.id ?? defaultGeminiModel;
  workspaceModelState.mockResolvedValue({ preferred: configuredModel, platform: defaultGeminiModel });
  generate.mockResolvedValue({ response: { text: () => '{"status":"clarify","claims":[]}' } });

  const answer = await generateWorkspaceAnswer(owner, question, messages, null);

  expect(getModel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: configuredModel }), expect.anything());
  expect(answer.replyModel).toBe(configuredModel);
});

it('tracks the failed attempt and attributes a reply to the fallback model when available', async () => {
  const alternative = geminiModels[1]?.id;
  const response = { text: () => '{"status":"clarify","claims":[]}', usageMetadata: { totalTokenCount: 74 } };
  generate.mockRejectedValueOnce(new Error('Model unavailable')).mockResolvedValueOnce({ response });

  const pending = generateWorkspaceAnswer(owner, question, messages);
  if (!alternative) {
    await expect(pending).rejects.toThrow('Workspace AI is temporarily unavailable');
    expect(recordWorkspaceGeneration).toHaveBeenCalledExactlyOnceWith(owner, 'reply', defaultGeminiModel, undefined);
    return;
  }

  const answer = await pending;
  expect(answer.replyModel).toBe(alternative);
  expect(recordWorkspaceGeneration).toHaveBeenNthCalledWith(1, owner, 'reply', defaultGeminiModel, undefined);
  expect(recordWorkspaceGeneration).toHaveBeenNthCalledWith(2, owner, 'reply', alternative, response);
  expect(getModel).toHaveBeenNthCalledWith(2, expect.objectContaining({
    model: 'gemini-helium',
    generationConfig: expect.objectContaining({
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: 'low' },
    }),
  }), { timeout: 9_000 });
});

it('uses the saved platform default when the chat and workspace models are unavailable', async () => {
  const platform = geminiModels[1]?.id ?? defaultGeminiModel;
  workspaceModelState.mockResolvedValue({ preferred: 'gemini-retired-workspace-fixture', platform });
  generate.mockResolvedValue({ response: { text: () => '{"status":"clarify","claims":[]}' } });

  const answer = await generateWorkspaceAnswer(owner, question, messages, 'gemini-retired-chat-fixture');

  expect(getModel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ model: platform }), expect.anything());
  expect(answer.replyModel).toBe(platform);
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

const institution = 'University of Bath';
const placementQuestion = 'Does BSc Economics at the University of Bath include a placement year?';
const placementParaphrase = 'Is there a placement year for BSc Economics at the University of Bath?';
const placementReply = 'The BSc Economics placement year is optional.';
const course = { id: 'economics-bsc', title: 'Courses.csv · Row 2', institution,
  excerpt: 'Program: BSc Economics · Length: 3 years · Placement year: Optional' };
const masters = { ...course, id: 'economics-msc', title: 'Courses.csv · Row 3',
  excerpt: 'Program: MSc Economics · Length: 1 year · Placement year: Not available' };

function courseRows(bsc = course) {
  return { institutions: [institution], omittedInstitutions: [], rows: [bsc, masters] };
}

function geminiReply(text: string, sourceIds = ['S1']) {
  return { response: { text: () => JSON.stringify({ status: 'answered', claims: [{ text, sourceIds }] }) } };
}

async function warmPlacementCache() {
  const expiresAt = new Date(Date.now() + 30_000);
  const payloads = new Map<string, unknown>();
  const vectors = new Map<string, { scope: string }>();
  const vectorRequest = vi.fn(async (url: string, options: RequestInit) => {
    const { pathname } = new URL(url);
    const body = JSON.parse(String(options.body));
    if (pathname === '/upsert-data/workspace-answer-cache') {
      vectors.set(body.id, body.metadata);
      return Response.json({ result: 'Success' });
    }
    if (pathname === '/query-data/workspace-answer-cache') {
      // Give every candidate a high score so the query's exact filter has to
      // exclude the wrong fact, workspace, or evidence despite that score.
      const matches = [...vectors].filter(([, metadata]) => !body.filter || body.filter === `scope = '${metadata.scope}'`);
      return Response.json({ result: matches.map(([id]) => ({ id, score: 0.99 })) });
    }
    throw new Error('Unexpected Vector request');
  });
  vi.stubGlobal('fetch', vectorRequest);
  searchRows.mockResolvedValue(courseRows());
  query.mockResolvedValue({ rows: [{ expiresAt }] });
  evalRedis.mockImplementation(async (_script, [key], [id, entry]) => {
    payloads.set(key + id, JSON.parse(entry));
    return 1;
  });
  hmget.mockImplementation(async (key, ...ids) => Object.fromEntries(ids.map(id => [id, payloads.get(key + id)])));
  generate.mockResolvedValueOnce(geminiReply(placementReply));
  const first = await generateWorkspaceAnswer(owner, placementQuestion, []);
  expect(first.text).toBe(placementReply + ' [S1]');
  await first.populateCache!();
  expect(vectors.size).toBe(1);
  expect(payloads.size).toBe(1);
  return { expiresAt, vectorRequest };
}

it('reuses a cited reply for a differently worded question after retrieving current workspace rows', async () => {
  const { expiresAt } = await warmPlacementCache();
  const answer = await generateWorkspaceAnswer(owner, placementParaphrase, []);

  expect(answer.text).toBe(placementReply + ' [S1]');
  expect(answer.sources[0]).toMatchObject({ id: 'S1', excerpt: course.excerpt });
  expect(searchRows).toHaveBeenLastCalledWith(owner, placementParaphrase, [], false);
  expect(generate).toHaveBeenCalledOnce();
  expect(evalRedis.mock.calls[0][2][2]).toBe(expiresAt.getTime());
});

it.each([
  ['another workspace', placementParaphrase, 'different-workspace'],
  ['a different degree', placementParaphrase.replace('BSc', 'MSc'), owner],
  ['a different fact', 'How long is BSc Economics at the University of Bath?', owner],
  ['changed evidence', placementParaphrase, owner],
  ['an expired answer', placementParaphrase, owner],
  ['a Vector cache outage', placementParaphrase, owner],
  ['a Redis cache outage', placementParaphrase, owner],
  ['an unconfigured cache', placementParaphrase, owner],
  ['a conversation with prior context', placementParaphrase, owner],
])('generates a fresh answer for %s', async (scenario, text, workspaceId) => {
  const { expiresAt, vectorRequest } = await warmPlacementCache();
  if (scenario === 'changed evidence') searchRows.mockResolvedValue(courseRows({
    ...course, excerpt: course.excerpt.replace('Optional', 'Compulsory'),
  }));
  if (scenario === 'an expired answer') vi.spyOn(Date, 'now').mockReturnValue(expiresAt.getTime());
  if (scenario === 'a Vector cache outage') vectorRequest.mockRejectedValueOnce(new Error('Connection closed'));
  if (scenario === 'a Redis cache outage') hmget.mockRejectedValueOnce(new Error('Connection closed'));
  if (scenario === 'an unconfigured cache') vi.stubEnv('UPSTASH_VECTOR_REST_URL', '');
  const prior = scenario === 'a conversation with prior context' ? [messages[0]] : [];
  generate.mockResolvedValueOnce(geminiReply('Fresh answer from the current evidence.'));

  expect((await generateWorkspaceAnswer(workspaceId, text, prior)).text).toBe('Fresh answer from the current evidence. [S1]');
  expect(generate).toHaveBeenCalledTimes(2);
});
