import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from './chat/components/ThemeToggle';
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
  metadataBase: new URL('https://uni-desk-showcase.vercel.app'),
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'Uni Desk', title, description, url: '/', images: [shareImage] },
  twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
};

export default function Home() {
  return (
    <div className={`desk-theme ${styles.page}`}>
      <header className={`${styles.wrap} ${styles.header}`}>
        <div className={styles.brand}>
          <span className="desk-mark" aria-hidden="true" />
          Uni Desk
        </div>
        <div className={styles.headerActions}>
          <a href="#how-it-works">How it works</a>
          <ThemeToggle />
        </div>
      </header>

      <main className={styles.wrap}>
        <section className={styles.hero} aria-labelledby="showcase-title">
          <div className={styles.intro}>
            <p className={styles.kicker}>AI university help desk</p>
            <h1 id="showcase-title">University questions? Start here.</h1>
            <p className={styles.lede}>
              Ask about programs, admissions, and deadlines. Uni Desk uses Gemini and university
              sources to answer, and a staff member can join the same conversation.
            </p>
            <Link href="/chat" className="desk-primary" aria-describedby="demo-instructions">Try the demo <span aria-hidden="true">→</span></Link>
            <Link href="/workspace/sign-in" className={styles.workspaceLink}>Open Demo Workspace</Link>
            <p id="demo-instructions" className={styles.formNote}>Ask as a guest. Staff can review demo chats, so leave out personal details.</p>
            <div className={styles.photo} aria-hidden="true" />
          </div>

          <figure className={styles.example}>
            <figcaption className={styles.transcriptHeader}>
              <span className="desk-mark" aria-hidden="true" />
              <div>
                <strong>Admissions desk</strong>
                <span>Illustrative conversation</span>
              </div>
            </figcaption>
            <div className={styles.transcript}>
              <div className={styles.question}>
                <span>Student</span>
                <p>What should I prepare for the September intake?</p>
              </div>
              <div className={styles.answer}>
                <span>Uni Desk · AI assistant</span>
                <p>The sample checklist calls for your latest transcript and a copy of your ID. If your results are pending, an advisor can help you check what to submit.</p>
                <p className={styles.source}>Sample source · Admissions checklist</p>
              </div>
              <div className={styles.handoff}>An admissions advisor joins</div>
              <div className={`${styles.answer} ${styles.advisor}`}>
                <span>Admissions advisor</span>
                <p>Which program are you applying for? I can check the requirements with you.</p>
              </div>
            </div>
          </figure>
        </section>

        <section id="how-it-works" className={styles.stack} aria-labelledby="stack-title">
          <div className={styles.stackIntro}>
            <h2 id="stack-title">What happens after you ask?</h2>
            <p>The Next.js and React app brings retrieval, generation, and live support into one conversation.</p>
          </div>
          <ol className={styles.tech}>
            <li>
              <h3>Find relevant material</h3>
              <p>Upstash Vector retrieves matching excerpts from uploaded CSV and Excel files.</p>
            </li>
            <li>
              <h3>Draft an answer</h3>
              <p>Gemini uses the source material and the conversation. It can search the web for university questions when there’s no spreadsheet match or when you ask for contact details.</p>
            </li>
            <li>
              <h3>Hand off to staff</h3>
              <p>When you ask for help, a staff member can take over the same thread. Redis and server-sent events deliver updates to both sides.</p>
            </li>
          </ol>
        </section>
      </main>
    </div>
  );
}
