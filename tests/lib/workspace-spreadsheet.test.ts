import { describe, expect, it } from 'vitest';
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
