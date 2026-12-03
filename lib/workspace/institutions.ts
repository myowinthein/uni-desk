import type { WorkspaceSheet } from './contracts';
import { educationRetrievalContext, isEducationFollowUp, isEducationQuestion, recentEducationTopic, recentStudentQuestions, type PriorQuestion } from '@/lib/education-query';

export const WORKSPACE_MAX_INSTITUTION_LENGTH = 160;

export function workspaceInstitutionError(value: string) {
  const name = value.trim();
  if (name.length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\u0000-\u001f\u007f]/.test(name)) {
    return 'Use institution names of up to 160 characters on a single line.';
  }
}

export function labelWorkspaceSheets(sheets: WorkspaceSheet[], assignment = ''): WorkspaceSheet[] {
  const normalizeName = (name: string) => {
    const error = workspaceInstitutionError(name);
    if (error) throw new Error(error);
    return name.trim();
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
  'institution', 'institutions', 'list', 'long', 'many', 'much', 'offer', 'offers', 'programs',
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
    const californiaCampus = fullName.match(/^university of california (.+)$/)?.[1];
    const aliasesForName = californiaCampus
      ? [fullName, shortName, californiaCampus, `uc ${californiaCampus}`, `uc${californiaCampus.split(' ').map(word => word[0]).join('')}`]
      : [fullName, shortName];
    for (const alias of new Set(aliasesForName)) {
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

type WorkspaceSearchQuery = ReturnType<typeof workspaceInstitutionQuery> & {
  query: string;
  followUp?: { kind: 'new_institution' | 'reference'; earlierQuestion: string; recentDetail?: string };
  needsClarification?: boolean;
};

export function workspaceSearchQuery(question: string, names: string[], prior: readonly PriorQuestion[]): WorkspaceSearchQuery {
  const current = workspaceInstitutionQuery(question, names);
  const isInstitutionSwitch = (text: string) => /^(?:(?:what|how) about|and)\s+/i.test(text.trim());
  const recent = recentStudentQuestions(prior);
  const topic = recentEducationTopic(recent);
  if (current.institutions.length && !current.keywords && isInstitutionSwitch(question) && topic) {
    const recentDetail = recent.slice(0, recent.indexOf(topic)).find(isEducationFollowUp);
    return {
      ...current, keywords: workspaceInstitutionQuery(topic, names).keywords, query: question,
      followUp: { kind: 'new_institution', earlierQuestion: topic, recentDetail },
    };
  }

  const { query } = educationRetrievalContext(question, prior);
  if (query === question) return { ...current, query };
  const combined = workspaceInstitutionQuery(query, names);
  const previousScope = recent.map(text => ({ text, scope: workspaceInstitutionQuery(text, names) }))
    .find(({ text, scope }) => scope.institutions.length
      && (isEducationQuestion(text) || (!scope.keywords && isInstitutionSwitch(text))))?.scope;
  const institutions = current.institutions.length ? current.institutions : previousScope?.institutions ?? combined.institutions;
  const singularReference = isEducationFollowUp(question) && /\b(?:it|that|there|the other one)\b/i.test(question);
  return {
    ...combined, institutions, query,
    ...(topic ? { followUp: { kind: 'reference', earlierQuestion: topic } } : {}),
    needsClarification: !current.institutions.length && institutions.length > 1 && singularReference,
  };
}
