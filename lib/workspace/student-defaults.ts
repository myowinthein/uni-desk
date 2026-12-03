import { COLLEGE_SCORECARD_QUESTION, COLLEGE_SCORECARD_SAMPLE_NAME } from './college-scorecard';
import { DISCOVER_UNI_QUESTIONS, DISCOVER_UNI_SAMPLE_NAME } from './discover-uni';

export function studentWorkspaceLifetime({ expiresAt, maxExpiresAt, startedAt, extensionTimes }: {
  expiresAt: Date; maxExpiresAt: Date; startedAt?: Date; extensionTimes?: (Date | string)[] | null;
}) {
  return { expiresAt: expiresAt.toISOString(), maxExpiresAt: maxExpiresAt.toISOString(), serverNow: new Date().toISOString(),
    ...(startedAt && { startedAt: startedAt.toISOString() }),
    ...(extensionTimes && { extensionTimes: extensionTimes.map(time => new Date(time).toISOString()) }),
  };
}

export function workspaceStarterQuestions(filenames: Iterable<string>) {
  const names = new Set(filenames);
  const discover = names.has(DISCOVER_UNI_SAMPLE_NAME);
  const scorecard = names.has(COLLEGE_SCORECARD_SAMPLE_NAME);
  return [
    ...(discover ? DISCOVER_UNI_QUESTIONS.slice(0, scorecard ? 2 : 3) : []),
    ...(scorecard ? [COLLEGE_SCORECARD_QUESTION] : []),
    ...(discover || scorecard ? [] : [...names].slice(0, 2).map(name => `What programs are covered in ${name}?`)),
  ];
}
