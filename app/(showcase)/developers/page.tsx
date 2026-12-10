import type { Metadata } from 'next';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import styles from '../showcase.module.css';

export const metadata: Metadata = {
  title: 'Developer guide | Uni Desk',
  description: 'Run Uni Desk locally and trace how workspace sources become cited Gemini answers, with live handoff to staff.',
  alternates: { canonical: '/developers' },
};

const commandGroups = [
  {
    title: 'Setup and development',
    commands: [
      ['npm run db:setup', 'Apply pending PostgreSQL migrations and create a Super Admin if needed.'],
      ['npm run dev', 'Start the development server on port 3000.'],
      ['vercel dev', 'Run with the local Vercel queue broker to test chat title retries. Use Vercel CLI 59.26.0 or later.'],
    ],
  },
  {
    title: 'Production build',
    commands: [
      ['npm run build', 'Create and type-check the production build.'],
      ['npm start', 'Serve the production build locally after building.'],
    ],
  },
  {
    title: 'Tests and checks',
    commands: [
      ['npm test', 'Run the Vitest suite with mocked integrations.'],
      ['npm test -- tests/api/workspace-conversations.test.ts tests/api/workspace-conversation-model.test.ts', 'Run workspace chat API tests.'],
      ['npm run test:watch', 'Rerun tests as files change.'],
      ['npm run test:coverage', 'Generate a coverage report.'],
      ['npm run type-check', 'Check TypeScript without emitting JavaScript.'],
      ['npm run lint', 'Open Next.js’s interactive ESLint setup in a fresh checkout.'],
    ],
  },
];

function TechnologyRow({ name, href, children }: { name: string; href: string; children: string }) {
  return (
    <div>
      <dt>
        <a className={styles.technologyLink} href={href}>
          {name}<ExternalReferenceIcon />
        </a>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

export default function DeveloperGuide() {
  return (
    <div className={styles.developerGuide}>
      <section className={styles.developerIntro} aria-labelledby="developer-title">
        <h1 id="developer-title">Inside Uni Desk</h1>
        <p className={styles.lede}>
          Set up Uni Desk locally and see how it creates temporary workspaces, imports sources, and connects student chat to the staff console.
        </p>
        <nav className={styles.contents} aria-label="Developer guide sections">
          <a href="#answer-pipeline">AI pipeline</a>
          <a href="#stack">Tech stack</a>
          <a href="#requirements">Requirements</a>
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
              <strong>Import sources.</strong> A new workspace copies the enabled platform catalog. Staff can add sources to that workspace’s library. CSV and Excel use LlamaParse by default when configured, with a built-in importer as a fallback. PDFs require LlamaParse, and Firecrawl imports public web pages.
            </li>
            <li>
              <strong>Retrieve, answer, and cite.</strong> Uni Desk searches the workspace library using Upstash Vector and PostgreSQL text search. Text search still runs if vector retrieval fails. Comparisons can search named institutions separately, and follow-ups can use earlier messages to resolve a university or program. Gemini answers from the retrieved evidence. Uni Desk checks the references and shows the spreadsheet sheet and row, PDF page, or web page where available.
            </li>
            <li>
              <strong>Hand off the chat.</strong> While the student is waiting for staff or staff has joined, Uni Desk saves student messages without generating AI replies. Redis and server-sent events keep both views up to date. Returning the chat to AI resumes generation for new questions.
            </li>
          </ol>
          <details className={styles.disclosure}>
            <summary>Where to look in the code</summary>
            <div className={styles.detailBody}>
              <p><code>app/api/workspace/conversations/[id]/route.ts</code> handles student and staff messages. It uses a client message ID to recognize a retry of a saved turn.</p>
              <p><code>lib/workspace/sources.ts</code> and <code>lib/workspace/answer.ts</code> handle the workspace’s retrieval and citations.</p>
              <p><code>app/workspace/(authenticated)/layout.tsx</code> shares the signed-in view across the Student and Staff routes, keeping the chat data and live connection in place when switching.</p>
              <p>Both views use the same temporary workspace session. The browser stores its token in an HttpOnly cookie. <code>lib/workspace/temporary.ts</code> looks up the token’s hash in PostgreSQL and checks whether the workspace has expired.</p>
              <p><code>lib/workspace/database-error.mjs</code> classifies PostgreSQL failures and retries eligible reads. <code>lib/workspace/llama-parse.ts</code> retries transient failures while polling an existing import job.</p>
            </div>
          </details>
        </div>
      </section>

      <section className={styles.guideSection} id="stack" aria-labelledby="stack-title">
        <h2 id="stack-title">Tech stack</h2>
        <div className={styles.guideGroups}>
          <div>
            <h3>App and hosting</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Next.js 14 App Router" href="https://nextjs.org/docs/14/app">Handles page routing and server-side API requests.</TechnologyRow>
              <TechnologyRow name="React 18" href="https://18.react.dev/">Renders the student, staff, and admin interfaces.</TechnologyRow>
              <TechnologyRow name="TypeScript" href="https://www.typescriptlang.org/docs/">Checks types in UI components and API routes.</TechnologyRow>
              <TechnologyRow name="Vercel" href="https://vercel.com/docs">Builds and hosts the Next.js app in production.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Retrieval and answers</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Upstash Vector" href="https://upstash.com/docs/vector/overall/getstarted">Finds source excerpts by semantic similarity.</TechnologyRow>
              <TechnologyRow name="Gemini" href="https://aistudio.google.com/docs">Generates answers from the retrieved evidence.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Source imports</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="LlamaParse" href="https://developers.llamaindex.ai/llamaparse/parse/getting_started/">Parses CSV, Excel, and PDF files for source imports.</TechnologyRow>
              <TechnologyRow name="SheetJS" href="https://docs.sheetjs.com/">Converts Excel sheets to CSV in the built-in importer.</TechnologyRow>
              <TechnologyRow name="Firecrawl" href="https://docs.firecrawl.dev/introduction">Fetches public web pages for the source library.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Storage and live updates</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="PostgreSQL" href="https://www.postgresql.org/docs/">Stores workspace and admin data. Runs text search.</TechnologyRow>
              <TechnologyRow name="Neon" href="https://neon.com/docs/postgres/overview">Runs the production PostgreSQL database.</TechnologyRow>
              <TechnologyRow name="Upstash Redis" href="https://upstash.com/docs/redis/overall/getstarted">Stores admin sessions and sources. Publishes events.</TechnologyRow>
              <TechnologyRow name="ioredis" href="https://github.com/redis/ioredis">Receives Redis events over TCP for live updates.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Background jobs</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Vercel Queues" href="https://vercel.com/docs/queues">Runs and retries background jobs for chat titles.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Testing</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Vitest" href="https://vitest.dev/guide/">Runs tests with mocked external integrations.</TechnologyRow>
            </dl>
          </div>
        </div>
      </section>

      <section className={styles.guideSection} id="requirements" aria-labelledby="requirements-title">
        <h2 id="requirements-title">Requirements</h2>
        <div className={`${styles.guideCopy} ${styles.guideGroups}`}>
          <div>
            <h3>Local tools</h3>
            <p>
              Use <a className={styles.technologyLink} href="https://nodejs.org/en/download">Node.js <ExternalReferenceIcon /></a> and{' '}
              <a className={styles.technologyLink} href="https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/">npm <ExternalReferenceIcon /></a> to run the app, and{' '}
              <a className={styles.technologyLink} href="https://git-scm.com/install/">Git <ExternalReferenceIcon /></a> to clone the repository.
            </p>
          </div>

          <div>
            <h3>Required services</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Gemini" href="https://aistudio.google.com/docs/api-key">An API key for AI answers, summaries, and chat titles.</TechnologyRow>
              <TechnologyRow name="Neon (PostgreSQL)" href="https://neon.com/docs/connect/connect-from-any-app">A database and a connection URL for the app.</TechnologyRow>
              <TechnologyRow name="Upstash Vector" href="https://upstash.com/docs/vector/overall/getstarted">A vector index with text embeddings.</TechnologyRow>
              <TechnologyRow name="Upstash Redis" href="https://upstash.com/docs/redis/overall/getstarted">REST credentials and a TCP connection URL for the same Redis database.</TechnologyRow>
            </dl>
          </div>

          <div>
            <h3>Optional imports</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="LlamaParse" href="https://developers.llamaindex.ai/llamaparse/general/api_key/">An API key for CSV, Excel, and PDF parsing. Only PDF uploads require it.</TechnologyRow>
              <TechnologyRow name="Firecrawl" href="https://docs.firecrawl.dev/introduction">An API key for importing public web pages.</TechnologyRow>
            </dl>
          </div>

          <div>
            <h3>Hosting on Vercel</h3>
            <p>
              Set up{' '}
              <a className={styles.technologyLink} href="https://vercel.com/marketplace/neon">Neon PostgreSQL <ExternalReferenceIcon /></a> and{' '}
              <a className={styles.technologyLink} href="https://vercel.com/marketplace/upstash">Upstash Redis and Vector <ExternalReferenceIcon /></a> via the Marketplace or their own consoles.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.guideSection} id="local-setup" aria-labelledby="setup-title">
        <h2 id="setup-title">Set up the project</h2>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li>
              <strong>Clone and configure.</strong>
              <pre className={styles.codeBlock}><code>{'git clone https://github.com/myowinthein/uni-desk.git\ncd uni-desk\nnpm ci\ncp .env.local.example .env.local'}</code></pre>
              <p>Fill in <code>.env.local</code> using the <a href="#environment">Environment variables</a> section below.</p>
            </li>
            <li>
              <strong>Set up PostgreSQL and Super Admin.</strong>
              <pre className={styles.codeBlock}><code>npm run db:setup</code></pre>
              <p>Enter the direct PostgreSQL owner URL and follow the prompts.</p>
            </li>
            <li>
              <strong>Start Uni Desk.</strong>
              <pre className={styles.codeBlock}><code>npm run dev</code></pre>
              <p>Open <code>http://localhost:3000</code> for the landing page or <code>http://localhost:3000/admin</code> for Super Admin.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className={`${styles.guideSection} ${styles.environmentSection}`} id="environment" aria-labelledby="environment-title">
        <h2 id="environment-title">Environment variables</h2>
        <div className={`${styles.guideCopy} ${styles.guideGroups}`}>
          <div>
            <h3>Core variables</h3>
            <dl className={styles.reference}>
              <div><dt><code>WORKSPACE_DATABASE_URL</code></dt><dd>PostgreSQL connection for temporary workspaces and Super Admin accounts.</dd></div>
              <div><dt><code>GEMINI_API_KEY</code></dt><dd>Authenticates Gemini requests for answers, summaries, and chat titles.</dd></div>
              <div><dt><code>KV_REST_API_URL</code> and <code>KV_REST_API_TOKEN</code></dt><dd>Redis REST endpoint and authentication token for data access and event publishing. The <code>UPSTASH_REDIS_REST_URL</code> and <code>UPSTASH_REDIS_REST_TOKEN</code> aliases also work.</dd></div>
              <div><dt><code>REDIS_URL</code></dt><dd>TCP connection for live subscribers. Use the same Redis database as the REST connection.</dd></div>
              <div><dt><code>UPSTASH_VECTOR_REST_URL</code> and <code>UPSTASH_VECTOR_REST_TOKEN</code></dt><dd>Vector index endpoint and authentication token for indexing and search.</dd></div>
              <div><dt><code>LLAMA_CLOUD_API_KEY</code></dt><dd>Enables LlamaParse for CSV, Excel, and PDF imports. PDF uploads require this key. CSV and Excel use LlamaParse by default when configured and can fall back to the built-in importer.</dd></div>
              <div><dt><code>FIRECRAWL_API_KEY</code></dt><dd>Enables public website imports into the platform catalog or a workspace library.</dd></div>
            </dl>
            <details className={styles.disclosure}>
              <summary>Optional variables</summary>
              <div className={styles.detailBody}>
                <dl className={styles.reference}>
                  <div><dt><code>GEMINI_SETTINGS_SECRET</code></dt><dd>Encrypts Gemini keys saved in Settings (32+ characters).</dd></div>
                  <div><dt><code>ADMIN_PASSKEY_ORIGIN</code></dt><dd>The exact site origin for admin passkey enrollment and sign-in. Use the deployed HTTPS origin or the local HTTP origin including its port.</dd></div>
                  <div><dt><code>CRON_SECRET</code></dt><dd>Authenticates the daily Vercel cleanup job at <code>/api/workspace/cleanup</code>.</dd></div>
                </dl>
              </div>
            </details>
          </div>

          <div>
            <h3>Where to set them</h3>
            <dl className={styles.reference}>
              <div><dt>Local development</dt><dd>Copy <code>.env.local.example</code> to <code>.env.local</code> and fill in the values for localhost. Git ignores <code>.env.local</code>.</dd></div>
              <div><dt>Production on Vercel</dt><dd>Open your Vercel project, go to <strong>Settings → Environment Variables</strong>, and select <strong>Production</strong> for these entries.</dd></div>
            </dl>
          </div>
        </div>
      </section>

      <section className={styles.guideSection} id="commands" aria-labelledby="commands-title">
        <h2 id="commands-title">Commands</h2>
        <div className={styles.guideGroups}>
          {commandGroups.map(({ title, commands }) => (
            <div key={title}>
              <h3>{title}</h3>
              <dl className={styles.reference}>
                {commands.map(([command, purpose]) => (
                  <div key={command}><dt><code>{command}</code></dt><dd>{purpose}</dd></div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
