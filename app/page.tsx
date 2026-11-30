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
  metadataBase: new URL('https://24edu-demo.vercel.app'),
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: { type: 'website', siteName: 'Uni Desk', title, description, url: '/', images: [shareImage] },
  twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
};

export default function Home() {
  return (
    <div className={styles.page}>
      <header className={`${styles.wrap} ${styles.header}`}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true" />
          Uni Desk
        </div>
        <ThemeToggle />
      </header>

      <main className={styles.wrap}>
        <section className={styles.hero} aria-labelledby="showcase-title">
          <div className={styles.intro}>
            <h1 id="showcase-title">AI chat for university questions</h1>
            <p>
              Uni Desk is a demo of how AI can answer questions about admissions,
              programs, and deadlines, with the option to ask a staff member for help.
            </p>
            <Link href="/chat" className={styles.primary} aria-describedby="demo-instructions">Try the demo</Link>
            <p id="demo-instructions" className={styles.formNote}>The demo asks for a name and contact details. Use fictional information.</p>
          </div>

          <figure className={styles.example}>
            <figcaption>Example conversation</figcaption>
            <div className={styles.question}>
              <span>Student</span>
              <p>When should I apply for the next intake?</p>
            </div>
            <div className={styles.answer}>
              <span>Uni Desk</span>
              <p>Deadlines vary by university and program. Which program are you considering?</p>
            </div>
          </figure>
        </section>

        <section className={styles.stack} aria-labelledby="stack-title">
          <div>
            <h2 id="stack-title">How it works</h2>
            <p>Built with Next.js and React. The demo is a testbed for integrations that improve answer quality or help staff support students.</p>
          </div>
          <dl className={styles.tech}>
            <div>
              <dt>Gemini</dt>
              <dd>Generates replies using the conversation and relevant source material.</dd>
            </div>
            <div>
              <dt>Upstash Vector</dt>
              <dd>Finds relevant rows in uploaded CSV and Excel files.</dd>
            </div>
            <div>
              <dt>Google Search grounding</dt>
              <dd>Gemini can search the web for university questions when there’s no spreadsheet match or when a student asks for contact details.</dd>
            </div>
            <div>
              <dt>Live staff handoff</dt>
              <dd>Lets staff take over the same conversation. Redis and server-sent events deliver updates.</dd>
            </div>
          </dl>
        </section>
      </main>
    </div>
  );
}
