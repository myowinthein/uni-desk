import { NextRequest, NextResponse } from 'next/server';
import { platformGemini } from '@/lib/gemini-settings';
import { redis, sessionMessagesKey, sessionModelKey } from '@/lib/redis';
import { isModel, getModelsToTry } from '@/app/chat/constants';
import type { SessionMessage } from '@/lib/types';
import { verifyAdminToken } from '@/lib/admin-auth';
import { checkGuestSession, getManagedGuestSession, sessionNotFound, UUID_RE } from '@/lib/guest-auth';
import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import { CONVERSATION_SUMMARY_PROMPT } from '@/lib/prompts';
import { isGeminiRateLimit } from '@/lib/gemini-errors';
import { conversationSummaryTranscript, SUMMARY_MODEL_TIMEOUT_MS } from '@/lib/conversation-summary';

export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID_RE.test(params.id)) {
    return NextResponse.json({ error: 'Invalid session id' }, { status: 400 });
  }
  let guestId: string | undefined;
  if (!await verifyAdminToken(req)) {
    const access = await checkGuestSession(req, params.id);
    if (access.denied) return access.denied;
    guestId = access.guestId;
  } else if ((await getManagedGuestSession(params.id)).expired) {
    return sessionNotFound();
  }
  const { client: genAI, model: fallback } = await platformGemini();
  if (!genAI) {
    return NextResponse.json({ error: 'GEMINI_API_KEY not configured' }, { status: 500 });
  }

  const messages = await redis.get<SessionMessage[]>(sessionMessagesKey(params.id));
  if (!messages || messages.length === 0) {
    return NextResponse.json({ summary: 'No messages in this session yet.' });
  }
  if (guestId) {
    const limited = await checkGuestAiBudget(guestId);
    if (limited) return limited;
  }

  const transcript = conversationSummaryTranscript(messages);

  const storedModel = await redis.get<string>(sessionModelKey(params.id));
  const preferred = req.nextUrl.searchParams.get('model');
  const modelName = isModel(preferred) ? preferred : isModel(storedModel) ? storedModel : fallback;

  // Silently retry with the remaining models in order if the selected one fails,
  // same one-attempt-per-model pattern as job-buddy's modelsToTry.
  const modelsToTry = getModelsToTry(modelName, fallback);

  let summary: string | undefined;
  let rateLimited = false;
  for (const tryModel of modelsToTry) {
    const model = genAI.getGenerativeModel({
      model: tryModel,
      systemInstruction: CONVERSATION_SUMMARY_PROMPT,
    }, { timeout: SUMMARY_MODEL_TIMEOUT_MS });
    try {
      const result = await model.generateContent(transcript);
      const text = result.response.text().trim();
      if (text) {
        summary = text;
        break;
      }
    } catch (error) {
      rateLimited ||= isGeminiRateLimit(error);
    }
  }

  if (summary === undefined) {
    if (rateLimited) return NextResponse.json({ error: 'The AI has reached its request limit. Wait a moment and try again.' }, { status: 429 });
    console.error('Chat summary generation failed');
    return NextResponse.json({ error: 'Failed to generate summary, please try again' }, { status: 500 });
  }

  return NextResponse.json({ summary });
}
