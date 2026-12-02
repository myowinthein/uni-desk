import { expect, it } from 'vitest';
import { isCourseDiscovery, readDiscoveryAnswer } from '@/lib/course-discovery';
import { conversationSummaryTranscript } from '@/lib/conversation-summary';
import type { AnswerEvidence } from '@/lib/types';

const evidence: AnswerEvidence[] = [
  { id: 'S1', kind: 'row', title: 'Discover Uni sample.csv', excerpt: 'Institution: University of Bath · Program: BSc Psychology · Length: 4-year course · Placement year: Compulsory' },
  { id: 'S2', kind: 'row', title: 'Discover Uni sample.csv', excerpt: 'Institution: University of Bath · Program: BSc Psychology · Length: 3-year course · Placement year: Not available' },
];

it('keeps undecided students in exploration and switches back to evidence questions', () => {
  expect(isCourseDiscovery('Hi, I don’t know what I want to study. Can you help me?')).toBe(true);
  expect(isCourseDiscovery('Hi, I don’t really know what I want to study.')).toBe(true);
  const reply = readDiscoveryAnswer('{"question":"learning"}', []);
  const prior = [{ role: 'ai', text: reply!.text }];
  expect(isCourseDiscovery('I enjoy building things and I prefer projects.', prior)).toBe(true);
  expect(isCourseDiscovery('What is the tuition for BSc Psychology at Bath?', prior)).toBe(false);
});

it('offers small activities from stated interests even when the model leaves the choices empty', () => {
  const answer = readDiscoveryAnswer('{}', [], 'I like sketching and haven’t tried coding. What could I try for each path?');
  expect(answer?.text).toContain('Sketch two ways');
  expect(answer?.text).toContain('a short beginner coding exercise');
  expect(answer?.sources).toEqual([]);
});

it('keeps both interests in a two-option shortlist when the model suggests only one subject', () => {
  const courses: AnswerEvidence[] = [
    { ...evidence[0], id: 'S3', excerpt: 'Institution: University of York · Program: BSc Computer Science' },
    { ...evidence[0], id: 'S4', excerpt: 'Institution: University of York · Program: MEng Computer Science' },
    { ...evidence[0], id: 'S5', excerpt: 'Institution: University of York · Program: BSc Mathematics and Management' },
  ];
  const prior = [{ role: 'guest', text: 'I’m still torn between building software and learning how businesses make decisions.' }];
  const answer = readDiscoveryAnswer('{"optionIds":["S3","S4"]}', courses, 'Could you give me a two-option shortlist?', prior);
  expect(answer?.sources.map(source => source.id)).toEqual(['S3', 'S5']);
});

it('shows only real options and preserves the placement distinction between course variants', () => {
  const answer = readDiscoveryAnswer(JSON.stringify({
    optionIds: ['S1', 'S2', 'S99'], nextStep: 'placement', claim: 'Tuition is £1',
  }), evidence);
  expect(answer?.text).toContain('4-year course, compulsory placement year. [S1]');
  expect(answer?.text).toContain('3-year course, placement year unavailable in this listing. [S2]');
  expect(answer?.text).not.toMatch(/S99|£1/);
  expect(answer?.sources.map(source => source.id)).toEqual(['S1', 'S2']);
});

it('distinguishes spreadsheet snapshots from fictional samples in the summary input', () => {
  const transcript = conversationSummaryTranscript([
    { role: 'ai', text: 'Bath BSc Psychology options.', timestamp: '2026-12-02', sources: evidence },
    { role: 'ai', text: 'Cedarbridge admissions.', timestamp: '2026-12-02', sources: [{ ...evidence[0], kind: 'sample' }] },
  ]);
  expect(JSON.parse(transcript).map(({ sourceKinds }: { sourceKinds: string[] }) => sourceKinds)).toEqual([['row'], ['sample']]);
});
