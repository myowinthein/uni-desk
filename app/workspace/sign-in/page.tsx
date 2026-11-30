import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { workspaceAuth, workspaceUser } from '@/lib/workspace/auth';
import { WorkspaceSignIn } from './sign-in-form';

export const dynamic = 'force-dynamic';

export default async function WorkspaceSignInPage({ searchParams }: { searchParams: { error?: string } }) {
  const configured = Boolean(workspaceAuth());
  if (configured && await workspaceUser(headers())) redirect('/workspace');

  return (
    <main className="workspace-gate">
      <div className="workspace-gate-nav">
        <Link href="/chat" className="workspace-link">Back to public chat</Link>
        <ThemeToggle />
      </div>
      <section className="workspace-card">
        <h1>Demo Workspace</h1>
        <p>Upload a spreadsheet, ask questions about it, and try a staff handoff.</p>
        {configured
          ? <WorkspaceSignIn expired={Boolean(searchParams.error)} />
          : <p role="status">Workspace sign-in is currently unavailable. You can still try the public chatbot.</p>}
      </section>
    </main>
  );
}
