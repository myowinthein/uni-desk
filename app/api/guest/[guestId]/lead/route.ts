import { NextRequest, NextResponse } from 'next/server';
import { redis, leadKey } from '@/lib/redis';
import type { LeadData } from '@/lib/types';
import { getGuestId, signInAsGuest, UUID_RE } from '@/lib/guest-auth';

export async function GET(req: NextRequest, { params }: { params: { guestId: string } }) {
  if (!UUID_RE.test(params.guestId)) {
    return NextResponse.json({ error: 'Invalid guestId' }, { status: 400 });
  }
  const guestId = await getGuestId(req);
  if (!guestId) return signInAsGuest();
  if (guestId !== params.guestId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const lead = await redis.get<LeadData>(leadKey(params.guestId));
  if (!lead) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(lead);
}
