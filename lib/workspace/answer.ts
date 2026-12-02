import { platformGemini } from '@/lib/gemini-settings';
import { isGeminiRateLimit } from '@/lib/gemini-errors';
import { isModel, getModelsToTry } from '@/app/chat/constants';
import { isEducationFollowUp, isEducationQuestion } from '@/lib/education-query';
import { CLARIFY_PROGRAM, EDUCATION_ONLY, evidenceAnswerConfig, NO_VERIFIED_DETAILS, readEvidenceAnswer } from '@/lib/evidence-answer';
import { CONVERSATION_SUMMARY_PROMPT, PROMPT_CHAT_TITLE, PROMPT_EVIDENCE_FORMAT, PROMPT_LOCAL_DATA } from '@/lib/prompts';
import type { WorkspaceMessage } from './contracts';
import { DISCOVER_UNI_COURSE_COLUMN, isDiscoverUniCourseUrl } from './discover-uni';
import { workspaceModel } from './model';
import { searchWorkspaceRows } from './sources';

export async function generateWorkspaceAnswer(ownerId: string, question: string, messages: WorkspaceMessage[], preference?: unknown, needsTitle = false) {
  const latest = messages.at(-1);
  const prior = latest?.role === 'guest' && latest.text === question ? messages.slice(0, -1) : messages;
  const [{ rows: matches, institutions, omittedInstitutions, followUp, needsClarification }, { client: generativeAI, model: fallback }, workspaceDefault] = await Promise.all([
    searchWorkspaceRows(ownerId, question, prior), platformGemini(), workspaceModel(ownerId),
  ]);
  if (needsClarification) return { text: CLARIFY_PROGRAM, sources: [] };
  const sources = matches.map(({ title, excerpt, institution }, index) => {
    const courseField = excerpt.split(' · ').find((field) => field.startsWith(`${DISCOVER_UNI_COURSE_COLUMN}: `));
    const url = courseField?.slice(DISCOVER_UNI_COURSE_COLUMN.length + 2);
    const courseUrl = url && isDiscoverUniCourseUrl(url) ? url : undefined;
    const displayExcerpt = courseUrl ? excerpt.split(' · ').filter((field) => field !== courseField).join(' · ') : excerpt;
    return { kind: 'row' as const, id: `S${index + 1}`, title, excerpt: displayExcerpt, institution, courseUrl };
  });
  if (!sources.length) {
    const text = institutions.length
      ? `I couldn’t find that information for ${new Intl.ListFormat('en').format(institutions)} in the workspace sources.`
      : isEducationQuestion(question) || isEducationFollowUp(question) ? NO_VERIFIED_DETAILS : EDUCATION_ONLY;
    return { text, sources };
  }

  if (!generativeAI) throw new Error('Workspace AI is not configured');
  const modelId = isModel(preference) ? preference : workspaceDefault ?? fallback;
  const systemInstruction = [
    PROMPT_LOCAL_DATA,
    'Answer using only evidence uploaded to this workspace. Name the institution when a row identifies one.',
    'Cedarbridge University in the Cedarbridge sample is fictional. The Discover Uni sample is a snapshot; do not present it as a live course catalogue.',
    'When citing the U.S. College Scorecard, identify the figures as institution-wide and give the source release date shown in the evidence. Preserve the currency, cohort and measurement period. Compare only metrics with the same definition.',
    'The institutions field identifies the current scope. When followUp.kind is new_institution, answer the earlierQuestion for the institution named in the latest question. When it is reference, answer the latest question using the exact program named in earlierQuestion and the current institution.',
    'Match the complete program name when it is given. A bachelor’s, an integrated master’s, and a joint degree are separate courses. Related rows do not make an exact match ambiguous. Use natural wording such as an optional placement year or no placement year in the sample.',
    'For comparisons, cover each requested institution with supporting evidence. Use partial if a requested institution is missing or listed in omittedInstitutions.',
    PROMPT_EVIDENCE_FORMAT,
    ...(needsTitle ? [PROMPT_CHAT_TITLE, 'Return it in the title field.'] : []),
  ].join(' ');
  const history = prior.filter(({ role, kind }) => role !== 'admin' && kind !== 'summary').slice(-12).map(({ role, text }) => ({ role, text }));
  const prompt = JSON.stringify({ question, followUp, recentMessages: history, institutions, omittedInstitutions, evidence: sources });

  let invalidEvidence = false;
  let quotaError: unknown;
  for (const model of getModelsToTry(modelId, fallback)) {
    try {
      const result = await generativeAI.getGenerativeModel({
        model, systemInstruction, generationConfig: evidenceAnswerConfig,
      }, { timeout: 9_000 }).generateContent(prompt);
      const answer = readEvidenceAnswer(result.response.text(), sources);
      if (answer) return answer;
      invalidEvidence = true;
    } catch (error) {
      if (isGeminiRateLimit(error)) quotaError = error;
    }
  }
  if (invalidEvidence) return { text: NO_VERIFIED_DETAILS, sources: [] };
  throw quotaError ?? new Error('Workspace AI is temporarily unavailable');
}

export async function summarizeWorkspace(ownerId: string, messages: WorkspaceMessage[], preference?: unknown) {
  if (!messages.length) return 'No messages in this conversation yet.';
  const [{ client, model: fallback }, workspaceDefault] = await Promise.all([platformGemini(), workspaceModel(ownerId)]);
  if (!client) throw new Error('Workspace AI is not configured');
  const selected = isModel(preference) ? preference : workspaceDefault ?? fallback;
  const transcript = JSON.stringify(messages.filter(message => message.kind !== 'summary').map(({ role, text }) => ({ role, text })));
  let quotaError: unknown;
  for (const model of getModelsToTry(selected, fallback)) {
    try {
      const result = await client.getGenerativeModel({
        model, systemInstruction: CONVERSATION_SUMMARY_PROMPT,
      }, { timeout: 9_000 }).generateContent(transcript);
      const text = result.response.text().trim();
      if (text) return text;
    } catch (error) {
      if (isGeminiRateLimit(error)) quotaError = error;
    }
  }
  throw quotaError ?? new Error('Workspace summary is temporarily unavailable');
}
