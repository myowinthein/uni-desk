import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { temporarySession } from '@/lib/workspace/temporary';
import { WorkspaceStart } from './workspace-start';

export const dynamic = 'force-dynamic';

export default async function WorkspaceStartPage({ searchParams }: { searchParams: { expired?: string } }) {
  const session = process.env.WORKSPACE_DATABASE_URL ? await temporarySession(headers(), true) : null;
  if (session && session.expiresAt > new Date()) redirect('/workspace');
  return <WorkspaceStart configured={Boolean(process.env.WORKSPACE_DATABASE_URL)}
    expired={Boolean(session || searchParams.expired)} />;
}
