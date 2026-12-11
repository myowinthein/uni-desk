import type { WorkspaceSheet } from './contracts';

const questionLimit = 3;
const programHeader = /^(?:program(?:me)?|course|degree)(?: (?:name|title))?$/i;
const missingValue = /^(?:[-–—]+|n\/?a|n\.a\.|not (?:provided|available|applicable)|unknown|tbc|tbd|null)$/i;

type Subject = { program: string; institution: string; at: string };
const fields: { headers: RegExp; question: (subject: Subject) => string | undefined }[] = [
  { headers: /^(?:length|duration|(?:course|program(?:me)?) (?:length|duration))$/i,
    question: ({ program, at }) => program ? `How long is ${program}${at}?` : undefined },
  { headers: /^entry requirements?$/i,
    question: ({ program, at }) => program ? `What are the entry requirements for ${program}${at}?` : undefined },
  { headers: /^(?:placement|placement year|work placement)$/i,
    question: ({ program, at }) => program ? `Does ${program}${at} include a placement year?` : undefined },
  { headers: /^(?:application deadline|application closing date)$/i,
    question: ({ program, at, institution }) => program ? `When do applications close for ${program}${at}?`
      : institution ? `When do applications close at ${institution}?` : undefined },
  { headers: /^graduation rate(?:$| \()/i,
    question: ({ institution }) => institution ? `What is the graduation rate at ${institution}?` : undefined },
  { headers: /^(?:(?:in-state |out-of-state )?tuition(?: and fees| fees)?(?: \([A-Z]{3}\))?|(?:course |program(?:me)? )fees)$/i,
    question: ({ program, at, institution }) => program ? `What are the tuition fees for ${program}${at}?`
      : institution ? `What are the tuition fees at ${institution}?` : undefined },
  { headers: /^year abroad$/i,
    question: ({ program, at }) => program ? `Does ${program}${at} offer a year abroad?` : undefined },
];

// Use headings that identify the topic, and explicit deadlines in unstructured text.
const sectionTopics = [
  [/\b(?:entry requirements?|admission requirements?)\b/i, 'entry requirements'],
  [/\b(?:how to apply|application process)\b/i, 'how to apply'],
  [/\bapplication (?:deadlines?|closing dates?)\b/i, 'application deadlines'],
  [/\b(?:tuition|course fees|fees and funding)\b/i, 'tuition fees'],
  [/\bscholarships?\b/i, 'scholarships'],
  [/\b(?:work placements?|placement years?)\b/i, 'placements'],
  [/\b(?:student accommodation|student housing)\b/i, 'student accommodation'],
  [/\badmissions?\b/i, 'admissions'],
  [/\b(?:campus|student) services\b/i, 'student services'],
] as const;

function label(value: string | undefined) {
  const text = value?.trim().replace(/[ \t]+/g, ' ') ?? '';
  return text.length <= 90 && !missingValue.test(text) && /\p{L}/u.test(text)
    && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'’()+-]*$/u.test(text) ? text : '';
}

function institutionLabel(value: string | undefined) {
  const name = label(value);
  return /^university of\b/i.test(name) ? `the ${name}` : name;
}

function spreadsheetQuestions(sheet: WorkspaceSheet) {
  const headers = sheet.headers.map(header => header.trim());
  const programColumn = headers.findIndex(header => programHeader.test(header));
  const institutionColumn = headers.findIndex(header => /^institution(?: name)?$/i.test(header));
  const questions: string[] = [];
  for (const { headers: matching, question } of fields) {
    const column = headers.findIndex(header => matching.test(header));
    if (column === -1) continue;
    for (const row of sheet.rows) {
      const value = row[column]?.trim();
      if (!value || missingValue.test(value)) continue;
      const program = label(row[programColumn]);
      const institution = institutionLabel(row[institutionColumn]);
      if (programColumn !== -1 && !program) continue;
      const result = question({ program, institution, at: institution ? ` at ${institution}` : '' });
      if (!result) continue;
      questions.push(result);
      break;
    }
    if (questions.length === questionLimit) break;
  }
  if (!questions.length && institutionColumn >= 0 && programColumn >= 0) {
    const row = sheet.rows.find(row => label(row[programColumn]) && institutionLabel(row[institutionColumn]));
    if (row) questions.push(`Which programs are listed at ${institutionLabel(row[institutionColumn])}?`);
  }
  return questions;
}

function documentQuestions(sheet: WorkspaceSheet, column: number, title: string) {
  const questions = new Set<string>();
  let topic: string | undefined;
  let codeFence: string | undefined;
  for (const row of sheet.rows) {
    for (const line of (row[column] ?? '').split('\n')) {
      const marker = line.match(/^\s*(```+|~~~+)/)?.[1][0];
      if (marker) {
        codeFence = codeFence === marker ? undefined : codeFence ?? marker;
        continue;
      }
      if (codeFence) continue;
      const heading = line.match(/^#{1,6}\s+(.+)/)?.[1];
      if (heading) {
        topic = sectionTopics.find(([pattern]) => pattern.test(heading))?.[1];
      } else if (/\p{L}.{12}/u.test(line.trim()) && !/^\s*(?:\[[^\]]+\]\(|!\[|<)/.test(line)) {
        const deadline = /^\s*(?:applications? close(?: on| by)?|apply by|application deadline:)\s+\S/i.test(line);
        const subject = deadline ? 'application deadlines' : topic;
        if (subject) questions.add(`What does ${title || 'the source'} say about ${subject}?`);
        topic = undefined;
      }
    }
    if (questions.size >= questionLimit) break;
  }
  return [...questions].slice(0, questionLimit);
}

export function sourceStarterQuestions(filename: string, sheets: readonly WorkspaceSheet[]) {
  const stored = sheets[0]?.starterQuestions;
  if (stored) return stored;
  const title = label(sheets[0]?.website?.title?.split(/\s[|–—]\s/, 1)[0])
    || label(filename.replace(/\.(?:csv|xlsx?|pdf)$/i, '').replace(/_/g, ' '));
  const questions = new Set<string>();
  for (const sheet of sheets) {
    const content = sheet.headers.findIndex(header => header === 'Content');
    const document = content !== -1 && (Boolean(sheets[0]?.website) || /\.pdf$/i.test(filename));
    for (const question of document ? documentQuestions(sheet, content, title) : spreadsheetQuestions(sheet)) {
      questions.add(question);
      if (questions.size === questionLimit) return [...questions];
    }
  }
  return [...questions];
}

export function withSourceStarterQuestions(filename: string, sheets: WorkspaceSheet[]) {
  const [first, ...rest] = sheets;
  // Store the questions with the canonical sheets so they move with the source.
  return first && !first.starterQuestions
    ? [{ ...first, starterQuestions: sourceStarterQuestions(filename, sheets) }, ...rest]
    : sheets;
}

export function workspaceStarterQuestions(bySource: readonly (readonly string[])[]) {
  const questions = new Set<string>();
  // Give each source a turn before taking a second question from any of them.
  for (let index = 0; index < questionLimit; index++) {
    for (const source of bySource) {
      if (source[index]) questions.add(source[index]);
      if (questions.size === questionLimit) return [...questions];
    }
  }
  return [...questions];
}
