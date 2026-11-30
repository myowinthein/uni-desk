import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  referrer: 'strict-origin',
  robots: { index: false, follow: false },
};

export default function WorkspaceConfirmPage({ searchParams }: { searchParams: { token?: string } }) {
  const token = searchParams.token;
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(token)) redirect('/workspace/sign-in?error=link');

  return (
    <main className="workspace-gate">
      <section className="workspace-card">
        <h1>Sign in to Uni Desk</h1>
        <p>Continue to open your workspace in this browser.</p>
        <form action="/api/workspace/auth/complete" method="post" className="workspace-form">
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="desk-primary">Continue to workspace</button>
        </form>
        <p><Link href="/workspace/sign-in" className="workspace-link">Request a new link</Link></p>
      </section>
    </main>
  );
}
