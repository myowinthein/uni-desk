import { NextRequest, NextResponse } from 'next/server';
import { platformGemini } from '@/lib/gemini-settings';
import { redis, sessionMessagesKey, sessionModelKey } from '@/lib/redis';
import { isModel } from '@/app/chat/constants';
import type { SessionMessage } from '@/lib/types';
import { verifyAdminToken } from '@/lib/admin-auth';
import { checkGuestSession, getManagedGuestSession, sessionNotFound, UUID_RE } from '@/lib/guest-auth';
import { checkGuestAiBudget } from '@/lib/guest-ai-budget';
import { isGeminiRateLimit } from '@/lib/gemini-errors';
import { summarizeConversationHistory } from '@/lib/conversation-summary';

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

  const storedModel = await redis.get<string>(sessionModelKey(params.id));
  const preferred = req.nextUrl.searchParams.get('model');
  const modelName = isModel(preferred) ? preferred : isModel(storedModel) ? storedModel : fallback;

  try {
    return NextResponse.json({ summary: await summarizeConversationHistory(genAI, messages, modelName, fallback) });
  } catch (error) {
    if (isGeminiRateLimit(error)) return NextResponse.json({ error: 'The AI has reached its request limit. Wait a moment and try again.' }, { status: 429 });
    console.error('Chat summary generation failed');
    return NextResponse.json({ error: 'Failed to generate summary, please try again' }, { status: 500 });
  }
}
