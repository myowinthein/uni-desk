import { educationRetrievalContext, isEducationFollowUp, isEducationQuestion, recentEducationTopic, recentStudentQuestions, type PriorQuestion } from '@/lib/education-query';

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

function institutionMatcher(names: string[]) {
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

  const orderedAliases = [...aliases].sort(([a], [b]) => b.length - a.length);
  return (question: string) => {
    let terms = ` ${canonical(question)} `;
    const institutions = new Set<string>();
    for (const [alias, matches] of orderedAliases) {
      if (matches.size !== 1 || !terms.includes(` ${alias} `)) continue;
      institutions.add([...matches][0]);
      terms = terms.replaceAll(` ${alias} `, ' ');
    }
    const compareAll = /\b(?:across|between|compare|which|what)\b.*\b(?:schools|institutions|universities|providers|colleges)\b/.test(terms);
    const scope = institutions.size ? [...institutions] : compareAll ? names : [];
    const keywords = terms.split(/ +/).filter((word) => word.length >= 3 && !questionWords.has(word)).join(' ');
    return { institutions: scope, keywords };
  };
}

export function workspaceInstitutionQuery(question: string, names: string[]) {
  return institutionMatcher(names)(question);
}

type WorkspaceSearchQuery = ReturnType<typeof workspaceInstitutionQuery> & {
  query: string;
  followUp?: { kind: 'new_institution' | 'reference'; earlierQuestion: string; recentDetail?: string };
  needsClarification?: boolean;
};

export function workspaceSearchQuery(question: string, names: string[], prior: readonly PriorQuestion[]): WorkspaceSearchQuery {
  const matchInstitutions = institutionMatcher(names);
  const current = matchInstitutions(question);
  const isInstitutionSwitch = (text: string) => /^(?:(?:what|how) about|and)\s+/i.test(text.trim());
  const recent = recentStudentQuestions(prior);
  const topic = recentEducationTopic(recent);
  if (current.institutions.length && !current.keywords && isInstitutionSwitch(question) && topic) {
    const recentDetail = recent.slice(0, recent.indexOf(topic)).find(isEducationFollowUp);
    return {
      ...current, keywords: matchInstitutions(topic).keywords, query: question,
      followUp: { kind: 'new_institution', earlierQuestion: topic, recentDetail },
    };
  }

  const { query } = educationRetrievalContext(question, prior);
  if (query === question) return { ...current, query };
  const combined = matchInstitutions(query);
  const previousScope = recent.map(text => ({ text, scope: matchInstitutions(text) }))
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
