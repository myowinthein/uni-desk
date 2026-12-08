import { NextRequest, NextResponse } from 'next/server';
import { type Tool } from '@google/generative-ai';
import { waitUntil } from '@vercel/functions';
import {
  redis,
  SOURCES_KEY,
  SESSIONS_ACTIVE_KEY,
  sessionMessagesKey,
  sessionModeKey,
  sessionMetaKey,
  sessionModelKey,
  guestSessionsKey,
} from '@/lib/redis';
import { publishGuestTitleChange, publishSession, publishSessions } from '@/lib/pubsub';
import { queryRelevantChunks } from '@/lib/vector';
import { isModel, getModelsToTry } from '@/app/chat/constants';
import { MAX_MESSAGE_LENGTH } from '@/lib/message-limits';
import { getGuestAccess, sessionNotFound, signInAsGuest, UUID_RE } from '@/lib/guest-auth';
import { saveTimedGuestMessages } from '@/lib/timed-guest-chat';
import { platformGemini } from '@/lib/gemini-settings';
import { isGeminiRateLimit } from '@/lib/gemini-errors';
import { guestExpiryOption } from '@/lib/guest-lifetime';
import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import { demoAdmissionsPrompt, demoAnswerEvidence, demoEvidenceNotice, mentionsDemoCampus } from '@/lib/demo-admissions';
import { webAnswerSources } from '@/lib/answer-sources';
import { publicHttpsUrl } from '@/lib/website-source';
import { GUEST_CHAT_TITLE_LIMIT, UNTITLED_CHAT, educationChatTitle, isUntitledChat, suggestedChatTitle } from '@/lib/chat-title';
import { educationRetrievalContext } from '@/lib/education-query';
import { discoveryCards, discoveryConfig, DISCOVERY_PROMPT, isCourseDiscovery, readDiscoveryAnswer } from '@/lib/course-discovery';
import { evidenceAnswerConfig, NO_VERIFIED_DETAILS, readEvidenceAnswer } from '@/lib/evidence-answer';
import { updateGuestChatTitle } from '@/lib/guest-chat-title';
import type { AnswerEvidence, AnswerSource, SessionMessage, SessionMeta, SessionMode, SourceEntry } from '@/lib/types';
import {
  PROMPT_LOCAL_DATA,
  PROMPT_EVIDENCE_FORMAT,
  PROMPT_CHAT_TITLE,
  PROMPT_NO_LOCAL_DATA,
  PROMPT_GROUNDING_ONLY,
  PROMPT_GROUNDING_WITH_CONTEXT,
} from '@/lib/prompts';

// ── Layer 1: topic gate ───────────────────────────────────────────────────────
// Grounding requires education context plus either no local chunks or a contact query.
const EDU_KEYWORDS = [
  'university', 'universities', 'college', 'colleges', 'course', 'courses',
  'program', 'programme', 'programs', 'programmes', 'degree', 'degrees',
  'diploma', 'bachelor', 'master', 'mba', 'phd', 'doctorate', 'postgraduate',
  'undergraduate', 'faculty', 'tuition', 'fee', 'fees', 'scholarship',
  'scholarships', 'intake', 'intakes', 'admission', 'admissions', 'application',
  'semester', 'credit', 'campus', 'campuses', 'student', 'students',
  'enroll', 'enrol', 'graduate', 'study', 'studies', 'academic', 'academics',
  'accredited', 'accreditation', 'school', 'institute', 'institution',
  'foundation', 'engineering', 'medicine', 'law', 'architecture', 'accounting',
  'finance', 'marketing', 'ranking', 'rankings', 'education',
];

function isEducationRelated(msg: string): boolean {
  const lower = msg.toLowerCase();
  // \buni\b catches "uni" as a standalone word (common shorthand for "university")
  // without false-positives from words like "unique", "reunify", "unit".
  return /\buni\b/.test(lower) || EDU_KEYWORDS.some((kw) => lower.includes(kw));
}

const deviceFields = ['browser', 'browserVersion', 'os', 'osVersion', 'device', 'timezone'];
// The installed SDK passes tools through, but its declarations predate Google Search for newer models.
const googleSearchTool = { googleSearch: {} } as Tool;

async function guestSourceEvidence(question: string): Promise<AnswerEvidence[]> {
  const uploads = await redis.get<SourceEntry[]>(SOURCES_KEY);
  const enabled = new Map((uploads ?? []).filter(source => source.enabled !== false).map(source => [source.id, source]));
  if (!enabled.size) return [];
  const chunks = await queryRelevantChunks(question, undefined, [...enabled.keys()]);
  return chunks.flatMap<AnswerEvidence>(({ sourceId, chunkIndex, text }, index) => {
    const source = sourceId ? enabled.get(sourceId) : undefined;
    if (!source) return [];
    const website = publicHttpsUrl(source.website?.url);
    if (website) return [{ kind: 'website' as const, id: `S${index + 1}`, title: source.filename, excerpt: text.slice(0, 2_000), sourceUrl: website.href }];
    const location = source.pageCount ? text.match(/^(Page \d+)\n/)?.[1] : text.match(/^Sheet: ([^\r\n]+)/)?.[1];
    const number = typeof chunkIndex === 'number' ? `Excerpt ${chunkIndex + 1}` : null;
    return [{
      kind: 'excerpt' as const, id: `S${index + 1}`,
      title: [source.filename, location, number].filter(Boolean).join(' · '),
      excerpt: text.slice(0, 2_000),
    }];
  });
}

export async function POST(req: NextRequest) {
  const payload = await req.json().catch(() => null);
  if (!payload || typeof payload !== 'object') {
    return NextResponse.json({ error: 'Invalid chat request' }, { status: 400 });
  }
  const { message, sessionId, guestId: requestedGuest, model, deviceInfo, clientMessageId } = payload as {
    message: string;
    sessionId: string;
    guestId?: string;
    model?: string;
    deviceInfo?: Record<string, string>;
    clientMessageId?: unknown;
  };

  if (!message || typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: 'Invalid message' }, { status: 400 });
  }
  if (typeof sessionId !== 'string' || !UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 });
  }
  if (requestedGuest !== undefined && (typeof requestedGuest !== 'string' || !UUID_RE.test(requestedGuest))) {
    return NextResponse.json({ error: 'Invalid guestId' }, { status: 400 });
  }
  if (clientMessageId !== undefined && (typeof clientMessageId !== 'string' || !UUID_RE.test(clientMessageId))) {
    return NextResponse.json({ error: 'Invalid clientMessageId' }, { status: 400 });
  }

  const guest = await getGuestAccess(req);
  if (!guest) return signInAsGuest();
  const guestId = guest.id;
  const expiry = guest.maxExpiresAt ? guestExpiryOption(guest.maxExpiresAt) : undefined;
  if (requestedGuest && requestedGuest !== guestId) return sessionNotFound();
  const now = Date.now();
  const [stored, storedMode, metadata] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(sessionId)),
    redis.get<SessionMode>(sessionModeKey(sessionId)),
    redis.get<SessionMeta>(sessionMetaKey(sessionId)),
  ]);
  if (metadata ? metadata.guestId !== guestId : stored !== null || storedMode !== null) {
    return sessionNotFound();
  }

  const messages = stored ?? [];
  const mode = storedMode ?? 'ai';

  if (clientMessageId && messages.some((entry) => entry.role === 'guest' && entry.clientMessageId === clientMessageId)) {
    return NextResponse.json({ error: 'Message already saved', messageSaved: true }, { status: 409 });
  }

  if (mode === 'ended' && expiry) {
    return NextResponse.json({ error: 'This conversation has ended. Start a new chat.' }, { status: 409 });
  }
  const gemini = mode === 'ai' ? await platformGemini() : null;
  if (mode === 'ai' && !gemini?.client) {
    return NextResponse.json({ error: 'GEMINI_API_KEY not configured' }, { status: 500 });
  }
  if (mode === 'ai') {
    const limited = await checkGuestAiBudget(guestId);
    if (limited) return limited;
  }

  const discovery = isCourseDiscovery(message, messages);
  const openingTitle = educationChatTitle(message, GUEST_CHAT_TITLE_LIMIT);
  const { query: retrieval, earlierQuestion } = educationRetrievalContext(message, messages);
  const createdAt = metadata?.createdAt ?? new Date(now).toISOString();
  if (!metadata) {
    const device = Object.fromEntries(deviceFields.flatMap((key) => {
      const value = deviceInfo?.[key];
      return typeof value === 'string' ? [[key, value.slice(0, 120)]] : [];
    }));
    const created = await redis.set(sessionMetaKey(sessionId), {
      ...device,
      title: openingTitle ?? UNTITLED_CHAT,
      createdAt,
      guestId,
      ...(guest.maxExpiresAt ? { guestMaxExpiresAt: guest.maxExpiresAt } : {}),
    }, expiry ? { nx: true, ...expiry } : { nx: true });
    if (!created) {
      const owner = await redis.get<SessionMeta>(sessionMetaKey(sessionId));
      return owner?.guestId === guestId
        ? NextResponse.json({ error: 'This conversation is starting. Try again.' }, { status: 409 })
        : sessionNotFound();
    }
  }

  messages.push({
    role: 'guest',
    text: message,
    timestamp: new Date().toISOString(),
    ...(clientMessageId ? { clientMessageId } : {}),
  });

  const sample = messages.some((turn) => turn.role === 'guest' && mentionsDemoCampus(turn.text));
  // Isolate sample conversations from live search and uploaded material.
  const evidencePromise = mode === 'ai' && !sample
    ? guestSourceEvidence(retrieval).catch(() => [])
    : Promise.resolve([]);

  if (guest.maxExpiresAt) {
    if (!await saveTimedGuestMessages(sessionId, guestId, guest.maxExpiresAt, mode, messages.length - 1, messages, true)) {
      return NextResponse.json({ error: 'This conversation changed. Refresh and try sending again.' }, { status: 409 });
    }
  } else {
    await Promise.all([
      redis.set(sessionMessagesKey(sessionId), messages),
      redis.zadd(SESSIONS_ACTIVE_KEY, { score: now, member: sessionId }),
      ...(!storedMode ? [redis.set(sessionModeKey(sessionId), 'ai')] : []),
      redis.zadd(guestSessionsKey(guestId), { score: now, member: sessionId }),
    ]);
  }

  let titleToRefine = metadata ? undefined : openingTitle;
  if (metadata && openingTitle && isUntitledChat(metadata.title)) {
    if (await updateGuestChatTitle(sessionId, metadata, openingTitle).catch(() => false)) {
      titleToRefine = openingTitle;
    }
  }
  await Promise.all([
    publishSession(sessionId, { messages, mode }),
    publishSessions({ kind: 'session', id: sessionId, firstMessage: messages.length === 1 }),
    ...(metadata && titleToRefine ? [publishGuestTitleChange(sessionId).catch(() => {})] : []),
  ]);

  if (mode !== 'ai') {
    return NextResponse.json({ waiting: true });
  }

  const evidence = sample ? demoAnswerEvidence : await evidencePromise;

  // Only a recognized follow-up inherits the prior education topic.
  const eduRelated = isEducationRelated(message) || Boolean(earlierQuestion && isEducationRelated(earlierQuestion));

  // Contact queries can enable grounding even with local chunks;
  // the education topic gate still applies.
  const isContactQuery = /\b(email|e-mail|phone|telephone|hotline|website|homepage|web address|contact)\b/i.test(message);

  const useGrounding = !discovery && !sample && eduRelated && (!evidence.length || isContactQuery);
  const useEvidenceAnswer = !useGrounding && evidence.length > 0;
  const answerInstruction = useGrounding
    ? evidence.length ? PROMPT_GROUNDING_WITH_CONTEXT : PROMPT_GROUNDING_ONLY
    : useEvidenceAnswer
      ? [PROMPT_LOCAL_DATA, sample ? demoAdmissionsPrompt() : '', PROMPT_EVIDENCE_FORMAT].filter(Boolean).join('\n\n')
      : PROMPT_NO_LOCAL_DATA;
  const titleFormat = useEvidenceAnswer
    ? 'Return it in the title field.'
    : 'Put it on the final line inside <chat-title> and </chat-title>. Keep the answer before that line.';
  const systemInstruction = titleToRefine ? `${answerInstruction}\n\n${PROMPT_CHAT_TITLE} ${titleFormat}` : answerInstruction;
  const prompt = discovery
    ? JSON.stringify({ question: message, courseCards: discoveryCards(evidence) })
    : evidence.length ? JSON.stringify({ question: message, earlierQuestion, evidence }) : message;

  const modelName = isModel(model) ? model : gemini!.model;
  await redis.set(sessionModelKey(sessionId), modelName, ...(expiry ? [expiry] : []));

  // Build Gemini history from stored messages (exclude the message just sent)
  const geminiHistory = messages
    .slice(0, -1)
    .filter((m) => m.role === 'guest' || m.role === 'ai')
    .slice(-20)
    .map((m) => ({
      role: m.role === 'guest' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));

  // Silently retry with the remaining models in order if the selected one fails,
  // same one-attempt-per-model pattern as job-buddy's modelsToTry.
  const modelsToTry = getModelsToTry(modelName, gemini!.model);
  const firstUser = geminiHistory.findIndex(({ role }) => role === 'user');

  let text: string | undefined;
  let newTitle: string | undefined;
  let sources: AnswerSource[] = [];
  let rateLimited = false;
  let invalidEvidence = false;
  for (const tryModel of modelsToTry) {
    try {
      const geminiModel = gemini!.client!.getGenerativeModel({
        model: tryModel,
        systemInstruction: discovery ? DISCOVERY_PROMPT : systemInstruction,
        ...(useGrounding ? { tools: [googleSearchTool] } : {}),
        ...(discovery || useEvidenceAnswer ? { generationConfig: discovery ? discoveryConfig : evidenceAnswerConfig } : {}),
      });
      const chat = geminiModel.startChat({ history: firstUser < 0 ? [] : geminiHistory.slice(firstUser) });
      const result = await chat.sendMessage(prompt);
      const answer = result.response.text();
      if (discovery || useEvidenceAnswer) {
        const checked = discovery
          ? readDiscoveryAnswer(answer, evidence, message, messages.slice(0, -1))
          : readEvidenceAnswer(answer, evidence);
        if (!checked) {
          invalidEvidence = true;
          continue;
        }
        ({ text, sources } = checked);
        if (sample && sources.length) text = `${text}\n\n${demoEvidenceNotice}`;
        if (titleToRefine && 'title' in checked) newTitle = suggestedChatTitle(checked.title, GUEST_CHAT_TITLE_LIMIT);
      } else {
        const titleLine = answer.match(/\n+\s*<chat-title>([^\r\n<>]+)<\/chat-title>\s*$/i);
        sources = useGrounding ? webAnswerSources(result.response.candidates?.[0]?.groundingMetadata) : [];
        const body = titleLine ? answer.slice(0, titleLine.index).trim() : answer;
        const hasSupport = !useGrounding || sources.length > 0;
        text = hasSupport ? body : NO_VERIFIED_DETAILS;
        if (hasSupport && titleToRefine && titleLine) newTitle = suggestedChatTitle(titleLine[1], GUEST_CHAT_TITLE_LIMIT);
      }
      break;
    } catch (error) {
      rateLimited ||= isGeminiRateLimit(error);
    }
  }

  if (text === undefined && discovery) text = readDiscoveryAnswer('{}', evidence, message, messages.slice(0, -1))!.text;
  if (text === undefined && invalidEvidence) text = NO_VERIFIED_DETAILS;
  if (text === undefined) {
    console.error('Chat generation failed');
    const message = useGrounding
      ? 'Web search is temporarily unavailable. Try again or check the university’s official admissions site.'
      : rateLimited
        ? 'Request limit reached. Please wait a moment and try again.'
        : 'AI temporarily unavailable, please try again.';
    return NextResponse.json({
      error: message,
      code: useGrounding ? 'AI_WEB_UNAVAILABLE' : rateLimited ? 'AI_RATE_LIMITED' : 'AI_UNAVAILABLE',
      messageSaved: true,
    }, { status: 503 });
  }

  messages.push({
    role: 'ai', text, timestamp: new Date().toISOString(),
    ...(sources.length ? { sources } : {}),
  });
  if (guest.maxExpiresAt) {
    if (!await saveTimedGuestMessages(sessionId, guestId, guest.maxExpiresAt, 'ai', messages.length - 1, messages, false)) {
      return NextResponse.json({ waiting: true });
    }
  } else {
    await redis.set(sessionMessagesKey(sessionId), messages);
  }
  await publishSession(sessionId, { messages, mode: 'ai' });
  if (titleToRefine && newTitle && newTitle !== titleToRefine) {
    const expected = { guestId, createdAt, title: titleToRefine };
    waitUntil(updateGuestChatTitle(sessionId, expected, newTitle).then(async changed => {
      if (changed) await Promise.all([publishGuestTitleChange(sessionId), publishSessions({ kind: 'session', id: sessionId })]);
    }).catch(() => {}));
  }

  return NextResponse.json({ text });
}
