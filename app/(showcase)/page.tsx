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

      <section className={`${styles.guideSection} ${styles.practiceSection}`} id="practice" aria-labelledby="practice-title">
        <h2 id="practice-title">Two views, one workspace</h2>
        <div className={`${styles.guideCopy} ${styles.guideGroups}`}>
          <div className={`${styles.guideGroups} ${styles.practiceViews}`}>
            <div>
              <h3>Student view</h3>
              <ul className={styles.guideList}>
                <li>Ask about courses or compare universities using the workspace’s sources.</li>
                <li>Open <strong>Sources</strong> under an AI reply to check the evidence. Choose <strong>Ask for staff</strong> to request help in the same chat.</li>
                <li>Start a new chat or edit your demo profile under <strong>Profile</strong>.</li>
              </ul>
            </div>
            <div>
              <h3>Staff view</h3>
              <ul className={styles.guideList}>
                <li><strong>Sources.</strong> Preview the sample library, upload CSV or Excel files, and add PDFs or public web pages when those options are available.</li>
                <li><strong>Chats.</strong> Review conversations, take over a waiting chat, and return it to AI when you’re done.</li>
                <li>Manage demo profiles under <strong>Students</strong> and choose the default AI model under <strong>Settings</strong>.</li>
                <li>Use <strong>Dashboard</strong> to see message activity, chats, student participation, and sources.</li>
              </ul>
            </div>
          </div>
          <div>
            <h3>Quick demo walkthrough</h3>
            <ol className={styles.steps}>
              <li><strong>Pick a sample dataset.</strong> In Staff view, open <strong>Sources</strong> and preview either <strong>Discover Uni</strong> or <strong>U.S. College Scorecard</strong>.</li>
              <li><strong>Check an answer.</strong> In Student view, ask about a fact from that dataset and check whether the answer matches.</li>
              <li><strong>Test a new source.</strong> Add a file or URL in Staff view. Ask in Student view.</li>
              <li><strong>Review overall activity.</strong> Open <strong>Dashboard</strong> in Staff view to see how your test shows up in messages, chats, and sources.</li>
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
