import { headers } from 'next/headers';
import { Suspense } from 'react';
import { publicPageMetadata, siteName, siteUrl } from '@/lib/public-site';
import { temporaryWorkspaceStatus } from '@/lib/workspace/temporary';
import { GuideWalkthrough } from './guide-walkthrough';
import { SampleConversation } from './sample-conversation';
import { WorkspaceLink } from './workspace-link';
import styles from './showcase.module.css';

export const metadata = publicPageMetadata('/', 'Uni Desk | AI university Q&A demo',
  'Ask university questions with sample data, check the sources behind Gemini’s answers, and try a live handoff to staff.');

const website = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: siteName,
  url: siteUrl,
};

async function HomeWorkspaceLink() {
  const status = await temporaryWorkspaceStatus(headers()).catch(() => undefined);
  return <WorkspaceLink initialStatus={status} />;
}

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(website).replace(/</g, '\\u003c') }} />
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
        <h2 id="practice-title">Quick demo walkthrough</h2>
        <GuideWalkthrough />
      </section>
    </>
  );
}
