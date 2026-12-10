import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { temporarySession } from '@/lib/workspace/temporary';
import { WorkspaceStart } from './workspace-start';
import { readVerifiedSession } from '@/lib/workspace/database-error.mjs';
import { SessionUnavailable } from '../session-unavailable';

export const dynamic = 'force-dynamic';

export default async function WorkspaceStartPage({ searchParams }: { searchParams: { expired?: string; from?: string } }) {
  const configured = Boolean(process.env.WORKSPACE_DATABASE_URL);
  const session = configured ? await readVerifiedSession(() => temporarySession(headers(), true)) : null;
  if (session === undefined) return <SessionUnavailable />;
  if (session && session.expiresAt > new Date()) redirect('/workspace');

  const expired = Boolean(session || searchParams.expired);
  return <WorkspaceStart configured={configured} expired={expired}
    startAutomatically={!expired || searchParams.from === 'guide'} />;
}
