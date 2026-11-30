import type { Metadata } from 'next';
import Link from 'next/link';
import { SampleConversation } from './sample-conversation';
import styles from './showcase.module.css';

const title = 'Uni Desk | AI university Q&A demo';
const description = 'Try a university Q&A chatbot that combines Gemini, spreadsheet retrieval, Google Search grounding, and live handoff to staff.';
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

export default function Home() {
  return (
    <section className={styles.hero} aria-labelledby="showcase-title">
      <div className={styles.intro}>
        <p className={styles.kicker}>AI university help desk</p>
        <h1 id="showcase-title">University questions? Start here.</h1>
        <p className={styles.lede}>
          Ask about programs, admissions, and deadlines. Uni Desk uses Gemini and university
          sources to answer, and a staff member can join the same conversation.
        </p>
        <div className={styles.actions}>
          <Link href="/chat" className="desk-primary" aria-describedby="demo-instructions">Try the demo <span aria-hidden="true">→</span></Link>
          <Link href="/workspace/sign-in" className={styles.workspaceLink}>Open Demo Workspace</Link>
        </div>
        <p id="demo-instructions" className={styles.formNote}>Ask as a guest. Staff can review demo chats, so leave out personal details.</p>
        <div className={styles.photo} aria-hidden="true" />
      </div>
      <SampleConversation />
    </section>
  );
}
