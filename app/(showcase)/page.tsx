import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { temporaryWorkspaceStatus } from '@/lib/workspace/temporary';
import { SampleConversation } from './sample-conversation';
import { WorkspaceLink } from './workspace-link';
import styles from './showcase.module.css';

const title = 'Uni Desk | AI university Q&A demo';
const description = 'Ask university questions with sample data, check the sources behind Gemini’s answers, and try a live handoff to staff.';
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
          <h1 id="guide-title">University questions, answered in chat.</h1>
          <p className={styles.lede}>
            Ask about a course, check the sources behind the answer, and see how staff can step into the same chat. Try both views in a temporary Education Workspace.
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
            <li><strong>Open a temporary workspace.</strong> The demo starts in Student view with a fictional student and sample sources from Discover Uni and the U.S. College Scorecard. Return in the same browser within one hour, or extend the workspace by an hour at a time up to four hours total.</li>
            <li><strong>Ask a question and check the evidence.</strong> Ask about a course or compare institutions. Expand <strong>Sources</strong> under the answer to see excerpts from the spreadsheet rows, PDF pages, or web pages it cites.</li>
            <li><strong>Try a staff handoff.</strong> Choose <strong>Ask for staff</strong> in the student chat, then switch to Staff view and open the waiting chat under <strong>Chats</strong>. Choose <strong>Accept &amp; join</strong>, send a reply, then choose <strong>Return to AI</strong>.</li>
            <li><strong>Add to the source library.</strong> Under <strong>Sources</strong> in Staff view, upload a sample CSV or Excel file. You can also add a PDF or import a public web page when those options are available. The student chat searches the whole library automatically. Use the Institution column to label rows for different institutions in one spreadsheet.</li>
          </ol>
          <p>In Staff view, use <strong>Dashboard</strong> to review activity, <strong>Students</strong> to manage or export demo profiles, and <strong>Settings</strong> to choose the workspace’s default Gemini model.</p>
          <p>Use fictional student details and public or sample sources. Access ends when the workspace expires. Expired data is deleted during daily cleanup or when encountered on a later visit. To delete the demo sooner, choose <strong>End workspace</strong>.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="admin" aria-labelledby="admin-title">
        <h2 id="admin-title">Admin console</h2>
        <div className={styles.guideCopy}>
          <p>The platform console requires a Super Admin sign-in. Its dashboard shows active workspaces, student participation, and chats waiting for staff.</p>
          <ul className={styles.guideList}>
            <li>Open an active workspace to review its activity. Choose <strong>Assist as staff</strong> to reply in that workspace.</li>
            <li>Manage the shared source catalog. New workspaces get a copy of the enabled sources when they start.</li>
            <li>Set the platform Gemini key and default model, manage passkeys, and sign out other admin sessions in <strong>Settings</strong>.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
