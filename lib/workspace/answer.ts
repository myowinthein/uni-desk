import { platformGemini } from '@/lib/gemini-settings';
import { isModel, getModelsToTry } from '@/app/chat/constants';
import { educationRetrievalQuery } from '@/lib/education-query';
import { evidenceAnswerConfig, NO_VERIFIED_DETAILS, readEvidenceAnswer } from '@/lib/evidence-answer';
import { CONVERSATION_SUMMARY_PROMPT, PROMPT_EVIDENCE_FORMAT, PROMPT_LOCAL_DATA } from '@/lib/prompts';
import type { WorkspaceMessage } from './contracts';
import { DISCOVER_UNI_COURSE_COLUMN, isDiscoverUniCourseUrl } from './discover-uni';
import { workspaceModel } from './model';
import { searchWorkspaceRows } from './sources';

export async function generateWorkspaceAnswer(ownerId: string, question: string, messages: WorkspaceMessage[], preference?: unknown) {
  const latest = messages.at(-1);
  const prior = latest?.role === 'guest' && latest.text === question ? messages.slice(0, -1) : messages;
  const retrieval = educationRetrievalQuery(question, prior);
  const [{ rows: matches, institutions, omittedInstitutions }, { client: generativeAI, model: fallback }, workspaceDefault] = await Promise.all([
    searchWorkspaceRows(ownerId, retrieval), platformGemini(), workspaceModel(ownerId),
  ]);
  const sources = matches.map(({ title, excerpt, institution }, index) => {
    const courseField = excerpt.split(' · ').find((field) => field.startsWith(`${DISCOVER_UNI_COURSE_COLUMN}: `));
    const url = courseField?.slice(DISCOVER_UNI_COURSE_COLUMN.length + 2);
    const courseUrl = url && isDiscoverUniCourseUrl(url) ? url : undefined;
    const displayExcerpt = courseUrl ? excerpt.split(' · ').filter((field) => field !== courseField).join(' · ') : excerpt;
    return { kind: 'row' as const, id: `S${index + 1}`, title, excerpt: displayExcerpt, institution, courseUrl };
  });
  if (!sources.length) {
    const text = institutions.length
      ? `I couldn’t find matching rows for ${new Intl.ListFormat('en').format(institutions)}. Try a course name from their sources.`
      : 'I couldn’t find a matching row in this workspace. Try a program name from your spreadsheet or add another source.';
    return { text, sources };
  }

  if (!generativeAI) throw new Error('Workspace AI is not configured');
  const modelId = isModel(preference) ? preference : workspaceDefault ?? fallback;
  const systemInstruction = [
    PROMPT_LOCAL_DATA,
    'Answer using only evidence uploaded to this workspace. Name the institution when a row identifies one.',
    'Cedarbridge University in the Cedarbridge sample is fictional. The Discover Uni sample is a snapshot; do not present it as a live course catalogue.',
    'U.S. College Scorecard figures are historical and apply to whole institutions. Preserve the currency, cohort, and measurement period in the evidence. Compare only metrics with the same definition.',
    'For comparisons, cover each requested institution with supporting evidence. Use partial if a requested institution is missing or listed in omittedInstitutions.',
    PROMPT_EVIDENCE_FORMAT,
  ].join(' ');
  const history = prior.filter(({ role, kind }) => role !== 'admin' && kind !== 'summary').slice(-12).map(({ role, text }) => ({ role, text }));
  const prompt = JSON.stringify({ question, recentMessages: history, institutions, omittedInstitutions, evidence: sources });

  let invalidEvidence = false;
  for (const model of getModelsToTry(modelId, fallback)) {
    try {
      const result = await generativeAI.getGenerativeModel({
        model, systemInstruction, generationConfig: evidenceAnswerConfig,
      }, { timeout: 9_000 }).generateContent(prompt);
      const answer = readEvidenceAnswer(result.response.text(), sources);
      if (answer) return answer;
      invalidEvidence = true;
    } catch {
      // Try the remaining model before reporting an unavailable answer.
    }
  }
  if (invalidEvidence) return { text: NO_VERIFIED_DETAILS, sources: [] };
  throw new Error('Workspace AI is temporarily unavailable');
}

export async function summarizeWorkspace(ownerId: string, messages: WorkspaceMessage[], preference?: unknown) {
  if (!messages.length) return 'No messages in this conversation yet.';
  const [{ client, model: fallback }, workspaceDefault] = await Promise.all([platformGemini(), workspaceModel(ownerId)]);
  if (!client) throw new Error('Workspace AI is not configured');
  const selected = isModel(preference) ? preference : workspaceDefault ?? fallback;
  const transcript = JSON.stringify(messages.filter(message => message.kind !== 'summary').map(({ role, text }) => ({ role, text })));
  for (const model of getModelsToTry(selected, fallback)) {
    try {
      const result = await client.getGenerativeModel({
        model, systemInstruction: CONVERSATION_SUMMARY_PROMPT,
      }, { timeout: 9_000 }).generateContent(transcript);
      const text = result.response.text().trim();
      if (text) return text;
    } catch {
      // Try the next available model.
    }
  }
  throw new Error('Workspace summary is temporarily unavailable');
}
