import { expect, it } from 'vitest';
import { websiteSheets } from '@/lib/firecrawl';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { sourceStarterQuestions, withSourceStarterQuestions, workspaceStarterQuestions } from '@/lib/workspace/starter-questions';

it('bases questions on the replacement contents even when a known file name is reused', () => {
  const filename = 'Discover Uni sample.csv';
  const original: WorkspaceSheet[] = [{
    name: 'Programs', headers: ['Institution', 'Program', 'Length'],
    rows: [['University of Bath', 'BSc Computing', '3 years']],
  }];
  const replacement: WorkspaceSheet[] = [{
    name: 'Programs', headers: ['Institution', 'Program', 'Length', 'Entry requirements'],
    rows: [['Harbour College', 'BSc Design', 'N/A', 'Portfolio and interview']],
  }];
  const inherited = withSourceStarterQuestions(filename, original);
  const current = withSourceStarterQuestions(filename, replacement);

  expect(inherited[0].starterQuestions).toEqual(['How long is BSc Computing at the University of Bath?']);
  expect(current[0].starterQuestions).toEqual(['What are the entry requirements for BSc Design at Harbour College?']);
});

it('uses populated sections of a parsed web page while skipping navigation and empty headings', () => {
  const page = {
    url: 'https://college.example/admissions', title: 'Admissions | Harbour College', fetchedAt: '2026-12-11',
    markdown: '# Entry requirements\n[Read more](/requirements)\n\n## Scholarships\nThe college awards scholarships to first-year applicants.',
  };
  const sheets = websiteSheets(page);
  sheets[0].website = { url: page.url, title: page.title, fetchedAt: page.fetchedAt, digest: 'fixture' };

  expect(sourceStarterQuestions(page.title, sheets)).toEqual(['What does Admissions say about scholarships?']);
});

it('shows questions from different sources before filling the remaining slots', () => {
  expect(workspaceStarterQuestions([
    ['How long is BSc Design?', 'Does BSc Design include a placement year?', 'Does BSc Design offer a year abroad?'],
    ['What is the graduation rate at Harbour College?'],
    ['How long is BSc Design?'],
  ])).toEqual([
    'How long is BSc Design?',
    'What is the graduation rate at Harbour College?',
    'Does BSc Design include a placement year?',
  ]);
});
