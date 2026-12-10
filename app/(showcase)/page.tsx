import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { temporaryWorkspaceStatus } from '@/lib/workspace/temporary';
import { GuideWalkthrough } from './guide-walkthrough';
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
        <div>
          <h2 id="practice-title">Quick demo walkthrough</h2>
          <p>Ask questions in Student view. Manage sources, help students, and review activity in Staff view.</p>
        </div>
        <GuideWalkthrough />
      </section>
    </>
  );
}
