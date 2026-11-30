import { NextRequest, NextResponse } from 'next/server';
import { redis, guestSessionsKey, sessionMetaKey, sessionModeKey } from '@/lib/redis';
import type { SessionMeta, SessionMode } from '@/lib/types';
import { getGuestId, signInAsGuest, UUID_RE } from '@/lib/guest-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: { guestId: string } }
) {
  if (!UUID_RE.test(params.guestId)) {
    return NextResponse.json({ error: 'Invalid guest id' }, { status: 400 });
  }
  const guestId = await getGuestId(req);
  if (!guestId) return signInAsGuest();
  if (guestId !== params.guestId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const ids = (await redis.zrange(guestSessionsKey(params.guestId), 0, -1, {
    rev: true,
  })) as string[];

  if (ids.length === 0) return NextResponse.json([]);

  const p = redis.pipeline();
  for (const id of ids) {
    p.zscore(guestSessionsKey(params.guestId), id);
    p.get<SessionMeta>(sessionMetaKey(id));
    p.get<SessionMode>(sessionModeKey(id));
  }
  const results = await p.exec();

  const sessions = ids.flatMap((id, i) => {
    const score = results[i * 3] as number | null;
    const meta = results[i * 3 + 1] as SessionMeta | null;
    const mode = (results[i * 3 + 2] as SessionMode | null) ?? 'ai';
    if (meta?.guestId !== guestId) return [];
    return [{
      id,
      title: meta.title,
      createdAt: meta.createdAt,
      lastActiveAt: score ? new Date(score).toISOString() : new Date().toISOString(),
      mode,
    }];
  });

  return NextResponse.json(sessions);
}
