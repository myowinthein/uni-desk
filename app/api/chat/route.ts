import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  redis,
  SESSIONS_ACTIVE_KEY,
  sessionMessagesKey,
  sessionModeKey,
  sessionMetaKey,
  sessionModelKey,
  guestSessionsKey,
} from '@/lib/redis';
import { publishSession, publishSessions } from '@/lib/pubsub';
import { queryRelevantChunks } from '@/lib/vector';
import { resolveModel, getModelsToTry } from '@/app/chat/constants';
import { MAX_MESSAGE_LENGTH } from '@/lib/message-limits';
import type { SessionMessage, SessionMode } from '@/lib/types';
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

const genAI = process.env.GEMINI_API_KEY
  ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
  : null;


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const { message, sessionId, guestId, model, deviceInfo, clientMessageId } = (await req.json()) as {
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
  if (!UUID_RE.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid sessionId' }, { status: 400 });
  }
  if (guestId && !UUID_RE.test(guestId)) {
    return NextResponse.json({ error: 'Invalid guestId' }, { status: 400 });
  }
  if (clientMessageId !== undefined && (typeof clientMessageId !== 'string' || !UUID_RE.test(clientMessageId))) {
    return NextResponse.json({ error: 'Invalid clientMessageId' }, { status: 400 });
  }

  const now = Date.now();
  const [stored, storedMode] = await Promise.all([
    redis.get<SessionMessage[]>(sessionMessagesKey(sessionId)),
    redis.get<SessionMode>(sessionModeKey(sessionId)),
  ]);

  const messages = stored ?? [];
  const mode = storedMode ?? 'ai';
  const isFirstMessage = messages.length === 0;

  if (clientMessageId && messages.some((entry) => entry.role === 'guest' && entry.clientMessageId === clientMessageId)) {
    return NextResponse.json({ error: 'Message already saved', messageSaved: true }, { status: 409 });
  }

  if (mode === 'ai' && !genAI) {
    return NextResponse.json({ error: 'GEMINI_API_KEY not configured' }, { status: 500 });
  }

  messages.push({
    role: 'guest',
    text: message,
    timestamp: new Date().toISOString(),
    ...(clientMessageId ? { clientMessageId } : {}),
  });

  const extraWrites: Promise<unknown>[] = [];
  if (guestId) {
    extraWrites.push(redis.zadd(guestSessionsKey(guestId), { score: now, member: sessionId }));
    if (isFirstMessage) {
      const title = message.length > 40 ? message.slice(0, 40) + '…' : message;
      extraWrites.push(
        redis.set(sessionMetaKey(sessionId), {
          title,
          createdAt: new Date().toISOString(),
          guestId,
          ...(deviceInfo ?? {}),
        })
      );
    }
  }

  // Kick off the vector search alongside the Redis writes/publishes below —
  // it only depends on `message`, not on anything they produce.
  const relevantChunksPromise = mode === 'ai' ? queryRelevantChunks(message) : null;

  await Promise.all([
    redis.set(sessionMessagesKey(sessionId), messages),
    redis.zadd(SESSIONS_ACTIVE_KEY, { score: now, member: sessionId }),
    ...(!storedMode ? [redis.set(sessionModeKey(sessionId), 'ai')] : []),
    ...extraWrites,
  ]);

  await Promise.all([publishSession(sessionId, { messages, mode }), publishSessions()]);

  if (mode !== 'ai') {
    return NextResponse.json({ waiting: true });
  }

  const relevantChunks = await relevantChunksPromise!;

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

  const useGrounding = eduRelated && (relevantChunks.length === 0 || isContactQuery);

  let systemInstruction: string;

  if (useGrounding && relevantChunks.length > 0) {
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

  const modelName = resolveModel(model);
  await redis.set(sessionModelKey(sessionId), modelName);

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
  const modelsToTry = getModelsToTry(modelName);

  let text: string | undefined;
  let lastErr: unknown;
  for (const tryModel of modelsToTry) {
    const geminiModel = genAI!.getGenerativeModel({
      model: tryModel,
      systemInstruction,
      ...(useGrounding
        ? {
            tools: [
              {
                googleSearchRetrieval: {
                  dynamicRetrievalConfig: { dynamicThreshold: 0 },
                },
              },
            ],
          }
        : {}),
    });
    const chat = geminiModel.startChat({ history: geminiHistory });
    try {
      const result = await chat.sendMessage(message);
      text = result.response.text();
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (text === undefined) {
    console.error('[chat] Gemini error:', lastErr);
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

  messages.push({ role: 'ai', text, timestamp: new Date().toISOString() });
  await redis.set(sessionMessagesKey(sessionId), messages);
  await Promise.all([publishSession(sessionId, { messages, mode: 'ai' }), publishSessions()]);

  return NextResponse.json({ text });
}
