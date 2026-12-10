import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { temporarySession } from '@/lib/workspace/temporary';
import { WorkspaceStart } from './workspace-start';
import { readVerifiedSession } from '@/lib/workspace/database-error.mjs';
import { SessionUnavailable } from '../session-unavailable';

export const dynamic = 'force-dynamic';

export default async function WorkspaceStartPage({ searchParams }: { searchParams: { expired?: string } }) {
  const session = process.env.WORKSPACE_DATABASE_URL ? await readVerifiedSession(() => temporarySession(headers(), true)) : null;
  if (session === undefined) return <SessionUnavailable />;
  if (session && session.expiresAt > new Date()) redirect('/workspace');
  return <WorkspaceStart configured={Boolean(process.env.WORKSPACE_DATABASE_URL)}
    expired={Boolean(session || searchParams.expired)} />;
}
