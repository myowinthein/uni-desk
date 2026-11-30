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
    <>
      <section className={styles.hero} aria-labelledby="guide-title">
        <div className={styles.intro}>
          <h1 id="guide-title">From a question to a conversation.</h1>
          <p className={styles.lede}>
            Ask about a university as a guest, or sign in to try both sides of the admissions desk with your own spreadsheet.
          </p>
          <div className={styles.actions}>
            <Link href="/chat" className="desk-primary" aria-describedby="guide-demo-note">Try the demo <span aria-hidden="true">→</span></Link>
            <Link href="/workspace/sign-in" className={styles.workspaceLink}>Open Demo Workspace</Link>
          </div>
          <p className={styles.formNote} id="guide-demo-note">Staff can review public demo chats. Use fictional details.</p>
        </div>
        <SampleConversation />
      </section>

      <nav className={styles.contents} aria-label="User guide sections">
        <a href="#ask">Ask as a guest</a>
        <a href="#practice">Practice a handoff</a>
        <a href="#admin">Admin console</a>
      </nav>

      <section className={styles.guideSection} id="ask" aria-labelledby="ask-title">
        <h2 id="ask-title">Ask as a guest</h2>
        <div className={styles.guideCopy}>
          <h3>Start with a university question</h3>
          <p>
            Ask about programs, entry requirements, application documents, intake dates, or who to contact.
            The starter questions use a fictional university, Cedarbridge, so you can see how answers cite a sample admissions guide.
          </p>
          <h3>See where an answer came from</h3>
          <p>
            Gemini can answer using matching material from university spreadsheets. For real university questions, it can
            also use Google Search when it needs a source or you ask for contact details. Open the sources shown with an answer when available.
          </p>
          <h3>Keep the conversation going</h3>
          <p>
            Reopen a chat from the sidebar in the same browser, choose a model, or generate a summary. Request a staff handoff
            when you want a person to join. If AI is temporarily unavailable, Uni Desk tells you when your message was saved.
          </p>
          <h3>Update your details</h3>
          <p>Use <Link href="/profile">Profile</Link> to add or update your contact details, program of interest, and intended intake for this browser’s guest session.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="practice" aria-labelledby="practice-title">
        <div>
          <h2 id="practice-title">Practice a handoff</h2>
          <p>Demo Workspace</p>
        </div>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li><strong>Open your workspace.</strong> Sign in with an email link and pick a display name. Use the same email to return from another browser or device.</li>
            <li><strong>Add something to ask about.</strong> In Staff View, open Sources to upload, preview, or remove a CSV or Excel file. Use sample data. Matching rows may be sent to Gemini.</li>
            <li><strong>Try the student side.</strong> Ask about the file and review the cited rows. Start a new conversation or copy your latest public chat from this browser.</li>
            <li><strong>Try the staff side.</strong> Request help as a student, then switch to the Staff inbox to accept the request, reply, and hand the same chat back to AI. The workspace keeps the conversation and live connection open as you switch.</li>
          </ol>
          <p>The Leads tab has a fictional record you can export as CSV. In Settings, you can edit your workspace display name.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="admin" aria-labelledby="admin-title">
        <h2 id="admin-title">Admin console</h2>
        <div className={styles.guideCopy}>
          <p>The private console requires a separate admin login. It gives operators a shared inbox for public demo conversations.</p>
          <ul className={styles.guideList}>
            <li>Find and triage conversations, take over from Gemini, and hand them back when ready.</li>
            <li>Manage the public chatbot’s sources and review or export guest leads.</li>
            <li>Review the configured prompts in Settings and see aggregate activity in Workspaces.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
