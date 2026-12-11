import { describe, expect, it } from 'vitest';
import { workspaceInstitutionQuery, workspaceSearchQuery } from '@/lib/workspace/institutions';
import { formatWorkspaceRow, parseWorkspaceSpreadsheet } from '@/lib/workspace/spreadsheet';

describe('workspace spreadsheet evidence', () => {
  it('preserves sheet boundaries, quoted commas, and multiline values in the cited row', () => {
    const input = '\uFEFF# Sheet: Programs, 2027\r\nProgram,Requirement\r\n"Computing, BSc","Math\r\nand English"\r\n'
      + '# Sheet: Intakes\r\nProgram,Month\r\n"Business ""Design""",January\r\n';
    const [programs, intakes] = parseWorkspaceSpreadsheet(input);

    expect(programs.name).toBe('Programs, 2027');
    expect(programs.rows).toHaveLength(1);
    expect(formatWorkspaceRow(programs.headers, programs.rows[0])).toBe('Program: Computing, BSc · Requirement: Math\r\nand English');
    expect(intakes).toEqual({ name: 'Intakes', headers: ['Program', 'Month'], rows: [['Business "Design"', 'January']] });
  });

  it('rejects an unclosed cell instead of storing a corrupted record', () => {
    expect(() => parseWorkspaceSpreadsheet('Program,Intake\nDesign,"September\n')).toThrow('Close the quoted cell');
  });
});

it('uses the schools named in a comparison instead of ranking repeated institution names as course evidence', () => {
  const scope = workspaceInstitutionQuery('Compare Computer Science at Bath and the University of York', [
    'University of Bath', 'University of York', 'University of Bristol',
  ]);
  expect(new Set(scope.institutions)).toEqual(new Set(['University of Bath', 'University of York']));
  expect(scope.keywords).toBe('computer science');
});

it('keeps the program when the student switches universities and resolves “there” to the latest one', () => {
  const schools = ['University of Bristol', 'University of York'];
  const opening = { role: 'guest', text: 'How long is BSc Computer Science at the University of York?' };
  const pivot = { role: 'guest', text: 'What about Bristol?' };
  const switched = workspaceSearchQuery(pivot.text, schools, [opening]);
  const followUp = workspaceSearchQuery('Is the placement optional there?', schools, [opening, pivot]);

  expect(switched.institutions).toEqual(['University of Bristol']);
  expect(switched.keywords).toContain('bsc computer science');
  expect(followUp.institutions).toEqual(['University of Bristol']);
  expect(followUp.keywords).toContain('bsc computer science');
  expect(followUp.keywords).toContain('placement');
});

it('asks which institution a singular follow-up means after a comparison', () => {
  const schools = ['University of Bristol', 'University of York'];
  const comparison = { role: 'guest', text: 'Compare Computer Science at Bristol and York.' };

  expect(workspaceSearchQuery('How long is it?', schools, [comparison]).needsClarification).toBe(true);
  expect(workspaceSearchQuery('What about Bristol?', schools, [comparison]).needsClarification).toBeUndefined();
});

it('keeps the latest placement question when a student switches university', () => {
  const schools = ['University of Bath', 'University of Bristol'];
  const earlierQuestion = 'How long is BSc Economics at Bath?';
  const recentDetail = 'Does that course have an optional placement year?';
  const prior = [earlierQuestion, recentDetail].map(text => ({ role: 'guest', text }));
  expect(workspaceSearchQuery(recentDetail, schools, prior.slice(0, 1)).institutions).toEqual(['University of Bath']);
  expect(workspaceSearchQuery('What about Bristol?', schools, prior).followUp).toEqual({
    kind: 'new_institution', earlierQuestion, recentDetail,
  });
});
