import type { Metadata } from 'next';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import styles from '../showcase.module.css';

export const metadata: Metadata = {
  title: 'Developer guide | Uni Desk',
  description: 'Run Uni Desk locally and explore its spreadsheet retrieval, Gemini grounding, and live handoff architecture.',
  alternates: { canonical: '/developers' },
};

const commands = [
  ['npm run dev', 'Start the development server on port 3000.'],
  ['npm run build', 'Create and type-check the production build.'],
  ['npm start', 'Serve the production build locally after building.'],
  ['npm test', 'Run the Vitest suite with mocked integrations.'],
  ['npm test -- tests/api/chat.test.ts', 'Run only the public chat API tests.'],
  ['npm run test:watch', 'Rerun tests as files change.'],
  ['npm run test:coverage', 'Generate a coverage report.'],
  ['npm run type-check', 'Check TypeScript without emitting JavaScript.'],
  ['npm run lint', 'Open Next.js’s interactive ESLint setup in a fresh checkout.'],
];

export default function DeveloperGuide() {
  return (
    <div className={styles.developerGuide}>
      <section className={styles.developerIntro} aria-labelledby="developer-title">
        <h1 id="developer-title">Inside Uni Desk</h1>
        <p className={styles.lede}>
          Follow a question from spreadsheet retrieval to a Gemini answer, then see how a live conversation moves between AI and staff.
        </p>
        <nav className={styles.contents} aria-label="Developer guide sections">
          <a href="#answer-pipeline">AI pipeline</a>
          <a href="#stack">Tech stack</a>
          <a href="#local-setup">Local setup</a>
          <a href="#environment">Environment</a>
          <a href="#commands">Commands</a>
        </nav>
      </section>

      <section className={styles.guideSection} id="answer-pipeline" aria-labelledby="pipeline-title">
        <h2 id="pipeline-title">How an answer is built</h2>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li>
              <strong>Retrieve evidence.</strong> Uni Desk uses LlamaParse by default for CSV, Excel and PDF uploads. If LlamaParse cannot parse a spreadsheet, the built-in importer takes over. PDF imports require LlamaParse. The shared catalog is indexed in Upstash Vector for public chat.
              Each workspace searches its own source excerpts using a workspace-specific vector namespace and PostgreSQL text search. Named institutions are searched separately for comparisons. PostgreSQL text search still runs if vector retrieval fails.
            </li>
            <li>
              <strong>Generate and cite.</strong> Related follow-up questions can use an earlier university or program to find relevant evidence.
              The public chat can use Google Search grounding for education questions when spreadsheet matches are missing or contact details are requested.
              Source references are checked against the retrieved excerpts. Workspace citations identify the file and its PDF page or spreadsheet sheet and row when available.
              Enabled platform sources serve guest chat. New Education Workspaces copy that catalog; each workspace then uses its own sources.
            </li>
            <li>
              <strong>Hand off the thread.</strong> While a student is waiting for staff or staff has joined, incoming messages are saved without calling Gemini.
              Redis publishes updates and server-sent events deliver them to the views. Returning the conversation to AI resumes generation for new questions.
            </li>
          </ol>
          <details className={styles.disclosure}>
            <summary>Where to look in the code</summary>
            <div className={styles.detailBody}>
              <p><code>app/api/chat/route.ts</code> handles guest turns and grounding. It uses a client message ID to recognize a retry of a saved turn.</p>
              <p><code>lib/workspace/sources.ts</code> and <code>lib/workspace/answer.ts</code> handle the workspace’s retrieval and citations.</p>
              <p><code>app/workspace/(authenticated)/layout.tsx</code> shares the signed-in view across the Student and Staff routes, keeping the chat data and live connection in place when switching.</p>
            </div>
          </details>
        </div>
      </section>

      <section className={styles.guideSection} id="stack" aria-labelledby="stack-title">
        <h2 id="stack-title">Tech stack</h2>
        <dl className={styles.reference}>
          <div><dt>App and hosting</dt><dd>Next.js 14 App Router, React 18, TypeScript, and Vercel.</dd></div>
          <div><dt>Answers and sources</dt><dd>Gemini, Google Search grounding, Upstash Vector, LlamaParse, and SheetJS for fallback Excel imports.</dd></div>
          <div><dt>Storage and realtime</dt><dd>Upstash Redis via REST, ioredis over TCP for live subscriptions, and PostgreSQL for Education Workspace data. Production uses Neon for PostgreSQL.</dd></div>
          <div><dt>Background jobs</dt><dd>Vercel Queues retries Gemini conversation titles until they are saved or the workspace expires.</dd></div>
          <div><dt>Temporary workspace access</dt><dd>A random HttpOnly browser token grants access to an isolated temporary workspace. PostgreSQL stores its hash and enforces a one-hour expiry, extendable up to four hours.</dd></div>
          <div><dt>Testing</dt><dd>Vitest with mocked external integrations.</dd></div>
        </dl>
      </section>

      <section className={styles.guideSection} id="local-setup" aria-labelledby="setup-title">
        <h2 id="setup-title">Run it locally</h2>
        <div className={styles.guideCopy}>
          <h3>Requirements</h3>
          <p>Use Node.js 22.12 or newer in the 22.x series and npm. You’ll need a Gemini API key, an Upstash Vector index with text embeddings, and Redis REST and TCP access to the same database.</p>
          <ol className={styles.steps}>
            <li>
              <strong>Install from a clean checkout.</strong>
              <pre className={styles.codeBlock}><code>{'git clone https://github.com/myowinthein/uni-desk.git\ncd uni-desk\nnpm ci\ncp .env.local.example .env.local'}</code></pre>
            </li>
            <li><strong>Configure the core services.</strong> Fill in the <a href="#environment">environment variables</a>. PostgreSQL stores the Super Admin account and temporary Education Workspaces.</li>
            <li><strong>Start the app.</strong> Run <code>npm run dev</code> and open <code>http://localhost:3000</code>. Try the public chat at <code>/chat</code>, or sign in at <code>/admin/login</code> to upload a sample source.</li>
          </ol>
          <p>On Vercel, set the variables in the project environment. For production-style testing locally, run <code>npm run build</code>, then <code>npm start</code>.</p>
          <p>Uni Desk is available under the <a href="https://github.com/myowinthein/uni-desk/blob/main/LICENSE">MIT License <ExternalReferenceIcon /></a>.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="environment" aria-labelledby="environment-title">
        <h2 id="environment-title">Environment files</h2>
        <div className={styles.guideCopy}>
          <p><code>.env.local.example</code> lists variable names and placeholders. Put real values in the Git-ignored <code>.env.local</code>. Use development service credentials if you want to keep test data separate from production.</p>
          <details className={styles.disclosure}>
            <summary>Core variables</summary>
            <div className={styles.detailBody}>
              <dl className={styles.reference}>
                <div><dt><code>WORKSPACE_DATABASE_URL</code></dt><dd>PostgreSQL stores the Super Admin account, passkeys, and temporary workspace data. Login sessions and short-lived passkey challenges use Redis.</dd></div>
                <div><dt><code>GEMINI_API_KEY</code></dt><dd>Fallback access to the Gemini models in <code>app/chat/constants.ts</code>.</dd></div>
                <div><dt><code>GEMINI_SETTINGS_SECRET</code></dt><dd>Optional. Encrypts API keys saved in platform Settings.</dd></div>
                <div><dt><code>ADMIN_PASSKEY_ORIGIN</code></dt><dd>Optional. The exact site origin used for admin passkey enrollment and sign-in.</dd></div>
                <div><dt><code>KV_REST_API_URL</code> and <code>KV_REST_API_TOKEN</code></dt><dd>Redis data access and event publishing. The <code>UPSTASH_REDIS_REST_URL</code> and <code>UPSTASH_REDIS_REST_TOKEN</code> names also work.</dd></div>
                <div><dt><code>REDIS_URL</code></dt><dd>The TCP URL for subscribers. It must point to the same Redis database as the REST credentials.</dd></div>
                <div><dt><code>UPSTASH_VECTOR_REST_URL</code> and <code>UPSTASH_VECTOR_REST_TOKEN</code></dt><dd>The vector index endpoint and token for indexing and search.</dd></div>
              </dl>
              <p>Supply Redis REST and Vector credentials for the production build as well as runtime.</p>
            </div>
          </details>
          <details className={styles.disclosure}>
            <summary>Database and Education Workspace setup</summary>
            <div className={styles.detailBody}>
              <p>Apply workspace migrations <code>001</code> through <code>006</code> in <code>db/</code> in order. The one-time admin migration below applies migrations <code>007</code> and <code>008</code> and copies the existing admin account and any enrolled passkeys. Existing admin accounts need only unapplied schema migrations.</p>
              <p>For bootstrap or migration, temporarily supply <code>ADMIN_USERNAME</code> and a SHA-256 <code>ADMIN_PASSWORD_HASH</code> in the private environment file. Preview the migration, then apply it:</p>
              <pre className={styles.codeBlock}><code>{'node --env-file=.env.local scripts/migrate-super-admin.mjs\nnode --env-file=.env.local scripts/migrate-super-admin.mjs --apply'}</code></pre>
              <p>For existing passkeys, supply their original <code>ADMIN_PASSKEY_ORIGIN</code> or repeat <code>--passkey-origin &lt;origin&gt;</code> for each address. After verifying sign-in, remove the bootstrap username and password hash from the environment. Password login upgrades the migrated hash to salted Argon2id. Local and production use the same account when they share PostgreSQL.</p>
              <p>Super Admin Settings lets you change your username or password and sign out other sessions. A username change keeps active sessions. Changing your password requires your current password and signs out other sessions. You can also confirm sign-out directly. Revoked sessions lose access to private live updates.</p>
              <dl className={styles.reference}>
                <div><dt><code>WORKSPACE_DATABASE_URL</code></dt><dd>The PostgreSQL connection URL.</dd></div>
                <div><dt><code>LLAMA_CLOUD_API_KEY</code></dt><dd>Server-side key for LlamaParse in both Sources views. CSV and Excel can be imported without it.</dd></div>
                <div><dt><code>CRON_SECRET</code></dt><dd>A private random value authenticates the daily Vercel cleanup job at <code>/api/workspace/cleanup</code>.</dd></div>
              </dl>
            </div>
          </details>
        </div>
      </section>

      <section className={styles.guideSection} id="commands" aria-labelledby="commands-title">
        <h2 id="commands-title">Command reference</h2>
        <dl className={styles.reference}>
          {commands.map(([command, purpose]) => (
            <div key={command}><dt><code>{command}</code></dt><dd>{purpose}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}
