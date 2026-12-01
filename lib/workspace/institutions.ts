import type { WorkspaceSheet } from './contracts';

export const WORKSPACE_MAX_INSTITUTION_LENGTH = 160;

export function labelWorkspaceSheets(sheets: WorkspaceSheet[], assignment = ''): WorkspaceSheet[] {
  const normalizeName = (name: string) => {
    const trimmed = name.trim();
    if (trimmed.length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\u0000-\u001f\u007f]/.test(trimmed)) {
      throw new Error('Use institution names of up to 160 characters on a single line.');
    }
    return trimmed;
  };
  const institution = normalizeName(assignment);
  if (new Set(sheets.map(({ name }) => name)).size !== sheets.length) {
    throw new Error('Use a different name for each sheet.');
  }
  const hasLabels = sheets.some(({ headers }) => headers.some((header) => header.trim().toLowerCase() === 'institution'));

  return sheets.map((sheet) => {
    const columns = sheet.headers.flatMap((header, index) => header.trim().toLowerCase() === 'institution' ? [index] : []);
    if (columns.length > 1) throw new Error('Keep one Institution column per sheet.');
    const [column] = columns;
    if (column === undefined) {
      if (!institution && hasLabels) throw new Error('Add an Institution column to each sheet, or assign one institution to the file.');
      if (!institution) return sheet;
      return { ...sheet, headers: ['Institution', ...sheet.headers], rows: sheet.rows.map((row) => [institution, ...row]) };
    }

    const headers = sheet.headers.slice();
    headers[column] = 'Institution';
    const rows = sheet.rows.map((row) => {
      const label = normalizeName(row[column] ?? '');
      if (label && institution && label.toLowerCase() !== institution.toLowerCase()) {
        throw new Error('The Institution column contains a different name. Clear the file-wide assignment to keep each row’s institution.');
      }
      if (!label && !institution) throw new Error('Enter an institution for every data row.');
      const cells = row.slice();
      cells[column] = institution || label;
      return cells;
    });
    return { ...sheet, headers, rows };
  });
}

const questionWords = new Set([
  'about', 'across', 'and', 'any', 'are', 'between', 'can', 'college', 'colleges',
  'compare', 'could', 'course', 'courses', 'does', 'for', 'from', 'have', 'how',
  'institution', 'institutions', 'list', 'many', 'offer', 'offers', 'programs',
  'provider', 'providers', 'school', 'schools', 'show', 'some', 'the', 'their',
  'there', 'these', 'this', 'universities', 'university', 'versus', 'what',
  'which', 'with', 'you',
]);

function canonical(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
}

export function workspaceInstitutionQuery(question: string, names: string[]) {
  const aliases = new Map<string, Set<string>>();
  for (const name of names) {
    const fullName = canonical(name);
    const shortName = fullName
      .replace(/^(?:the )?(?:university|college|institute) of /, '')
      .replace(/ (?:university|college|institute)$/, '');
    for (const alias of new Set([fullName, shortName])) {
      if (!alias || (alias !== fullName && alias.length < 4)) continue;
      const matches = aliases.get(alias) ?? new Set();
      matches.add(name);
      aliases.set(alias, matches);
    }
  }

  let terms = ` ${canonical(question)} `;
  const institutions = new Set<string>();
  for (const [alias, matches] of [...aliases].sort(([a], [b]) => b.length - a.length)) {
    if (matches.size !== 1 || !terms.includes(` ${alias} `)) continue;
    institutions.add([...matches][0]);
    terms = terms.replaceAll(` ${alias} `, ' ');
  }
  const compareAll = /\b(?:across|between|compare|which|what)\b.*\b(?:schools|institutions|universities|providers|colleges)\b/.test(terms);
  const scope = institutions.size ? [...institutions] : compareAll ? names : [];
  const keywords = terms.split(/ +/).filter((word) => word.length >= 3 && !questionWords.has(word)).join(' ');
  return { institutions: scope, keywords };
}
