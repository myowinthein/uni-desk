import { DEMO_CAMPUS, DEMO_PROGRAMS } from '@/lib/demo-admissions';
import { WORKSPACE_MAX_SOURCE_ROWS, type WorkspaceSheet } from './contracts';

export const STARTER_SOURCE_NAME = 'Cedarbridge sample.csv';
export const STARTER_SOURCE_CSV = [
  'Institution,Program,Next intake,Length,Entry requirements,Documents',
  `${DEMO_CAMPUS},${DEMO_PROGRAMS.computerScience},September 2027,3 years,Secondary school qualification with mathematics,Transcript and ID`,
  `${DEMO_CAMPUS},${DEMO_PROGRAMS.businessManagement},January 2027,3 years,Secondary school qualification,Transcript and statement of interest`,
  `${DEMO_CAMPUS},${DEMO_PROGRAMS.design},September 2027,3 years,Secondary school qualification,Transcript and portfolio`,
].join('\n');

export function parseWorkspaceSpreadsheet(csv: string): WorkspaceSheet[] {
  const sheets: WorkspaceSheet[] = [];
  let sheet: WorkspaceSheet | undefined;
  let sheetName = '';
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let rowCount = 0;
  const input = csv.replace(/^\uFEFF/, '');

  const addRow = () => {
    row.push(field);
    if (row.some((cell) => cell.trim())) {
      if (row[0].startsWith('# Sheet: ')) {
        sheetName = row.join(',').slice('# Sheet: '.length).trim();
        sheet = undefined;
      } else if (!sheet) {
        sheet = { name: sheetName, headers: row, rows: [] };
        sheets.push(sheet);
      } else {
        sheet.rows.push(row);
        rowCount += 1;
        if (rowCount > WORKSPACE_MAX_SOURCE_ROWS) throw new Error(`Use at most ${WORKSPACE_MAX_SOURCE_ROWS} data rows per file.`);
      }
    }
    row = [];
    field = '';
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && !field) {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      addRow();
      if (char === '\r' && input[index + 1] === '\n') index += 1;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('Close the quoted cell in your CSV and try again.');
  if (field || row.length) addRow();

  const populated = sheets.filter(({ rows }) => rows.length > 0);
  if (!populated.length) throw new Error('Add a header row and at least one row of data.');
  return populated;
}

export function formatWorkspaceRow(headers: string[], cells: string[]) {
  return cells.flatMap((cell, index) => cell.trim() ? [`${headers[index] || `Column ${index + 1}`}: ${cell}`] : []).join(' · ');
}
