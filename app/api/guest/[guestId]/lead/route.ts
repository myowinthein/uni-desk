import { publishSessions } from '@/lib/pubsub';
import { guestExpiryOption } from '@/lib/guest-lifetime';
import { profileNameError, profileProgramError } from '@/lib/profile-fields';
import { workspaceBody, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';
import { NextRequest, NextResponse } from 'next/server';
import { redis, leadKey, LEADS_ALL_KEY } from '@/lib/redis';
import type { LeadData } from '@/lib/types';
import { getGuestAccess, getGuestId, signInAsGuest, UUID_RE } from '@/lib/guest-auth';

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

export async function PUT(req: NextRequest, { params }: { params: { guestId: string } }) {
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open Uni Desk to edit your profile.' }, 403);
  const guest = await getGuestAccess(req);
  if (!guest) return signInAsGuest();
  if (guest.id !== params.guestId) return workspaceJson({ error: 'Profile not found.' }, 404);
  const existing = await redis.get<LeadData>(leadKey(guest.id));
  const body = await workspaceBody(req).catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const program = typeof body?.programOfInterest === 'string' ? body.programOfInterest.trim() : '';
  if (profileNameError(name) || profileProgramError(program)) {
    return workspaceJson({ error: 'Enter a name up to 80 characters and a program up to 120 characters.' }, 400);
  }
  const lead: LeadData = {
    guestId: guest.id, name, email: '', phone: '', country: '', educationLevel: '',
    programOfInterest: program, intendedIntake: '', submittedAt: new Date().toISOString(),
    ...existing, temporary: Boolean(guest.maxExpiresAt),
  };
  lead.name = name;
  lead.programOfInterest = program;
  const expiry = guest.maxExpiresAt ? guestExpiryOption(guest.maxExpiresAt) : undefined;
  await Promise.all([
    redis.set(leadKey(guest.id), lead, ...(expiry ? [expiry] : [])),
    redis.zadd(LEADS_ALL_KEY, { score: Date.now(), member: guest.id }),
  ]);
  await publishSessions({ kind: 'leads' }).catch(() => {});
  return workspaceJson(lead);
}
