import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { temporaryWorkspaceTimeLeft } from '@/lib/workspace/temporary';
import { SampleConversation } from './sample-conversation';
import { WorkspaceLink } from './workspace-link';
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

async function HomeWorkspaceLink() {
  const expiresInMs = await temporaryWorkspaceTimeLeft(headers()).catch(() => 0);
  return <WorkspaceLink initialLifetimeMs={expiresInMs} />;
}

export default function Home() {
  return (
    <>
      <section className={styles.hero} aria-labelledby="guide-title">
        <div className={styles.intro}>
          <h1 id="guide-title">From a question to a conversation.</h1>
          <p className={styles.lede}>
            Ask a university question as a guest, or explore a temporary school workspace with sample data, a student chat, and a staff console.
          </p>
          <div className={styles.actions}>
            <div className={styles.guestAction}>
              <Link href="/chat" className="desk-primary" aria-describedby="guide-guest-note">Try guest chat <span aria-hidden="true">→</span></Link>
              <p className={styles.formNote} id="guide-guest-note">Staff can review guest chats. Use fictional details.</p>
            </div>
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
        <a href="#ask">Ask as a guest</a>
        <a href="#practice">School Workspace</a>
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
            Reopen a chat from the sidebar during your one-hour guest session. Extend it up to four hours, switch Gemini models, or generate a summary. Ask staff when you want a person to join, then return to AI or end the chat. If AI is temporarily unavailable, Uni Desk tells you when your message was saved.
          </p>
          <h3>Update your details</h3>
          <p>Use <Link href="/profile">Profile</Link> to edit your sample name and add a program of interest. You can start chatting without giving contact details.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="practice" aria-labelledby="practice-title">
        <h2 id="practice-title">Explore a school workspace</h2>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li><strong>Open a temporary workspace.</strong> Start immediately with a fictional school profile and sample sources. Your browser can return to it for one hour. Extend it by an hour at a time, up to four hours total.</li>
            <li><strong>Add something to ask about.</strong> In Staff View, open Sources to upload, preview, export, or remove a CSV or Excel file. Use sample data. Matching rows may be sent to Gemini.</li>
            <li><strong>Try the student side.</strong> Ask about the file and review the cited rows. Start a new conversation or copy your latest public chat from this browser.</li>
            <li><strong>Try the staff side.</strong> Request help as a student, then switch to the Staff inbox to accept the request, reply, and hand the same chat back to AI. The same conversation appears in both views.</li>
          </ol>
          <p>Use sample spreadsheets and fictional details. Expired workspace data is hard-deleted during daily cleanup and when encountered during new visits. Start fresh to delete your workspace immediately. Staff can review or export the demo profile under Students, and choose a default Gemini model under Settings.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="admin" aria-labelledby="admin-title">
        <h2 id="admin-title">Admin console</h2>
        <div className={styles.guideCopy}>
          <p>The private console requires a separate admin login. It opens to a dashboard of current public and workspace activity. The owner can switch into an active workspace and choose to assist as staff.</p>
          <ul className={styles.guideList}>
            <li>Find and triage conversations, take over from Gemini, and hand them back when ready.</li>
            <li>Manage the public chatbot’s sources and review or export guest leads.</li>
            <li>Set the shared Gemini key and default model, and manage passkey sign-in.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
