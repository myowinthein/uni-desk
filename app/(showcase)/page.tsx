import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { temporaryWorkspaceStatus } from '@/lib/workspace/temporary';
import { SampleConversation } from './sample-conversation';
import { WorkspaceLink } from './workspace-link';
import styles from './showcase.module.css';

const title = 'Uni Desk | AI university Q&A demo';
const description = 'Try a university Q&A workspace with sample sources, Gemini answers, and live handoff to staff.';
const shareImage = {
  url: '/uni-desk-social.png',
  width: 1200,
  height: 630,
  alt: 'Uni Desk, an AI university Q&A demo with live staff handoff',
};

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'Uni Desk', title, description, url: '/', images: [shareImage] },
  twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
};

async function HomeWorkspaceLink() {
  const status = await temporaryWorkspaceStatus(headers()).catch(() => undefined);
  return <WorkspaceLink initialStatus={status} />;
}

export default function Home() {
  return (
    <>
      <section className={styles.hero} aria-labelledby="guide-title">
        <div className={styles.intro}>
          <p className={styles.demoLabel}>Demo with UK and U.S. university data</p>
          <h1 id="guide-title">From a question to a conversation.</h1>
          <p className={styles.lede}>
            Explore a temporary education workspace with sample university data, a student chat, and a staff console.
          </p>
          <div className={styles.actions}>
            <Suspense fallback={
              <div className={styles.workspaceAction} role="status">
                <span className={styles.workspacePlaceholder} aria-hidden="true" />
                <span className="sr-only">Checking workspace status…</span>
              </div>
            }>
              <HomeWorkspaceLink />
            </Suspense>
          </div>
        </div>
        <SampleConversation />
      </section>

      <nav className={styles.contents} aria-label="User guide sections">
        <a href="#practice">Education Workspace</a>
        <a href="#admin">Admin console</a>
      </nav>

      <section className={styles.guideSection} id="practice" aria-labelledby="practice-title">
        <h2 id="practice-title">Explore an education workspace</h2>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li><strong>Open a temporary workspace.</strong> Start with a fictional education organization and the shared source catalog, including Discover Uni and U.S. College Scorecard. Your browser can return to it for one hour. Extend it by an hour at a time, up to four hours total.</li>
            <li><strong>Add something to ask about.</strong> Upload a source in Staff View to make it available in student chat. Assign a file to one institution or use the Institution column in a spreadsheet to cover several.</li>
            <li><strong>Try the student side.</strong> Ask about a course or compare institutions, then review the sources cited in the answer.</li>
            <li><strong>Try the staff side.</strong> Request help as a student, then switch to the Staff inbox to accept the request, reply, and hand the same chat back to AI. The same conversation appears in both views.</li>
          </ol>
          <p>Use sample spreadsheets and fictional details. Expired workspace data is hard-deleted during daily cleanup and when encountered during new visits. Choose End workspace to delete your workspace immediately. Staff can review or export the demo profile under Students, and choose a default Gemini model under Settings.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="admin" aria-labelledby="admin-title">
        <h2 id="admin-title">Admin console</h2>
        <div className={styles.guideCopy}>
          <p>The private console requires a separate admin login. The dashboard lists active workspaces. The owner can open a workspace and choose to assist as staff.</p>
          <ul className={styles.guideList}>
            <li>Find and triage conversations, take over from Gemini, and hand them back when ready.</li>
            <li>Manage the shared source catalog used by new demo workspaces.</li>
            <li>Set the shared Gemini key and default model, and manage passkey sign-in.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
