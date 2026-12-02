import { NextRequest, NextResponse } from 'next/server';
import { type Tool } from '@google/generative-ai';
import {
  redis,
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
import { guestExpiryOption } from '@/lib/guest-lifetime';
import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import { demoAdmissionsPrompt, demoAnswerSources, mentionsDemoCampus } from '@/lib/demo-admissions';
import { webAnswerSources } from '@/lib/answer-sources';
import { GUEST_CHAT_TITLE_LIMIT, UNTITLED_CHAT, isUntitledChat, openingChatTitle } from '@/lib/chat-title';
import { refineChatTitle } from '@/lib/generate-chat-title';
import { updateGuestChatTitle } from '@/lib/guest-chat-title';
import type { AnswerSource, SessionMessage, SessionMeta, SessionMode } from '@/lib/types';
import {
  PROMPT_LOCAL_DATA,
  PROMPT_LOCAL_DATA_SUFFIX_FOUND,
  PROMPT_LOCAL_DATA_SUFFIX_EMPTY,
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

  const openingTitle = openingChatTitle(message, GUEST_CHAT_TITLE_LIMIT);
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
  const relevantChunksPromise = mode === 'ai' && !sample
    ? queryRelevantChunks(message).catch(() => [])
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
    publishSessions(),
    ...(metadata && titleToRefine ? [publishGuestTitleChange(sessionId).catch(() => {})] : []),
  ]);

  if (mode !== 'ai') {
    return NextResponse.json({ waiting: true });
  }

  const relevantChunks = await relevantChunksPromise;

  // Check recent guest messages too so follow-up questions ("can you search online?")
  // inherit the education topic context from earlier in the session.
  const recentContext = messages
    .filter((m) => m.role === 'guest')
    .slice(-4)
    .map((m) => m.text)
    .join(' ');
  const eduRelated = isEducationRelated(message + ' ' + recentContext);

  // Contact queries can enable grounding even with local chunks;
  // the education topic gate still applies.
  const isContactQuery = /\b(email|e-mail|phone|telephone|hotline|website|homepage|web address|contact)\b/i.test(message);

  const useGrounding = !sample && eduRelated && (relevantChunks.length === 0 || isContactQuery);

  let systemInstruction: string;

  if (sample) {
    systemInstruction = demoAdmissionsPrompt();
  } else if (useGrounding && relevantChunks.length > 0) {
    // Chunks found but user wants contact info: provide program context + web search.
    systemInstruction =
      PROMPT_GROUNDING_WITH_CONTEXT +
      '\n\nHere are the relevant data excerpts for context:\n\n' +
      relevantChunks.join('\n\n');
  } else if (useGrounding) {
    // No local match: web search is the primary source.
    // Layer 2: system prompt restricts the grounded search to education topics only.
    systemInstruction = PROMPT_GROUNDING_ONLY;
  } else {
    systemInstruction = PROMPT_LOCAL_DATA;
    if (relevantChunks.length > 0) {
      systemInstruction += '\n\nHere are the relevant data excerpts:\n\n';
      systemInstruction += relevantChunks.join('\n\n');
      systemInstruction += PROMPT_LOCAL_DATA_SUFFIX_FOUND;
    } else {
      systemInstruction += PROMPT_LOCAL_DATA_SUFFIX_EMPTY;
    }
  }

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

  let text: string | undefined;
  let sources: AnswerSource[] = [];
  let lastErr: unknown;
  for (const tryModel of modelsToTry) {
    const geminiModel = gemini!.client!.getGenerativeModel({
      model: tryModel,
      systemInstruction,
      ...(useGrounding ? { tools: [googleSearchTool] } : {}),
    });
    const chat = geminiModel.startChat({ history: geminiHistory });
    try {
      const result = await chat.sendMessage(message);
      const answer = result.response.text();
      sources = sample
        ? demoAnswerSources(answer)
        : useGrounding ? webAnswerSources(result.response.candidates?.[0]?.groundingMetadata) : [];
      text = answer;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (text === undefined) {
    console.error('Chat generation failed');
    const isQuota = String(lastErr).includes('429') || String(lastErr).includes('quota');
    const message = isQuota
      ? 'Request limit reached. Please wait a moment and try again.'
      : 'AI temporarily unavailable, please try again.';
    return NextResponse.json({
      error: message,
      code: isQuota ? 'AI_RATE_LIMITED' : 'AI_UNAVAILABLE',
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
  await Promise.all([publishSession(sessionId, { messages, mode: 'ai' }), publishSessions()]);
  if (titleToRefine && gemini) {
    const expected = { guestId, createdAt, title: titleToRefine };
    refineChatTitle(guestId, message, GUEST_CHAT_TITLE_LIMIT, async (title) => {
      if (title !== expected.title && await updateGuestChatTitle(sessionId, expected, title)) {
        await Promise.all([publishGuestTitleChange(sessionId), publishSessions()]);
      }
    }, gemini);
  }

  return NextResponse.json({ text });
}
