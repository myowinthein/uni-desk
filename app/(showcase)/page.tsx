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
          <h1 id="guide-title">AI chatbot for university Q&amp;A</h1>
          <p className={styles.lede}>
            Start a demo workspace in one click with no account or subscription. It lasts one hour, and you can extend it to four. All workspace data is deleted after it expires.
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

      <section className={styles.guideSection} id="practice" aria-labelledby="practice-title">
        <h2 id="practice-title">Two views, one workspace</h2>
        <div className={styles.guideCopy}>
          <dl className={styles.reference}>
            <div><dt>Student view</dt><dd>Ask course questions, check sources, and request help from staff.</dd></div>
            <div><dt>Staff view</dt><dd>Manage the workspace’s sources and student profiles, and reply to waiting chats.</dd></div>
          </dl>
          <h3>Try both views</h3>
          <ol className={styles.steps}>
            <li>Open the demo and ask about a course in <strong>Student view</strong>.</li>
            <li>Check <strong>Sources</strong> under the answer, then select <strong>Ask for staff</strong>.</li>
            <li>Switch to <strong>Staff view</strong>, open the waiting chat under <strong>Chats</strong>, and select <strong>Accept &amp; join</strong> to reply.</li>
          </ol>
          <details className={styles.disclosure}>
            <summary>What else can I try?</summary>
            <div className={styles.detailBody}>
              <p>Ask about courses from the Discover Uni or U.S. College Scorecard samples. In Staff view, add a sample spreadsheet under <strong>Sources</strong>, review activity in <strong>Dashboard</strong>, or create another demo profile under <strong>Students</strong>.</p>
            </div>
          </details>
          <details className={styles.disclosure}>
            <summary>How long does the demo last?</summary>
            <div className={styles.detailBody}>
              <p>Return in the same browser within one hour, or extend the demo up to four hours total. Use fictional details and public or sample sources. Choose <strong>End workspace</strong> to delete the demo early. Expired workspaces are removed during cleanup.</p>
            </div>
          </details>
        </div>
      </section>
    </>
  );
}
