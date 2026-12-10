import type { Metadata } from 'next';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import styles from '../showcase.module.css';

export const metadata: Metadata = {
  title: 'Developer guide | Uni Desk',
  description: 'Run Uni Desk locally and trace how workspace sources become cited Gemini answers, with live handoff to staff.',
  alternates: { canonical: '/developers' },
};

const commands = [
  ['npm run dev', 'Start the development server on port 3000.'],
  ['vercel dev', 'Run with the local Vercel queue broker to test chat title retries. Use Vercel CLI 59.26.0 or later.'],
  ['npm run build', 'Create and type-check the production build.'],
  ['npm start', 'Serve the production build locally after building.'],
  ['npm test', 'Run the Vitest suite with mocked integrations.'],
  ['npm test -- tests/api/workspace-conversations.test.ts tests/api/workspace-conversation-model.test.ts', 'Run workspace chat API tests.'],
  ['npm run test:watch', 'Rerun tests as files change.'],
  ['npm run test:coverage', 'Generate a coverage report.'],
  ['npm run type-check', 'Check TypeScript without emitting JavaScript.'],
  ['npm run lint', 'Open Next.js’s interactive ESLint setup in a fresh checkout.'],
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
              <TechnologyRow name="LlamaParse" href="https://developers.llamaindex.ai/llamaparse/parse/getting_started/">Extracts content from spreadsheets and PDFs.</TechnologyRow>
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
              <TechnologyRow name="LlamaParse" href="https://developers.llamaindex.ai/llamaparse/general/api_key/">An API key for PDF uploads. CSV and Excel can use the built-in importer.</TechnologyRow>
              <TechnologyRow name="Firecrawl" href="https://docs.firecrawl.dev/introduction">An API key for importing public web pages.</TechnologyRow>
            </dl>
          </div>

          <div>
            <h3>Using Vercel</h3>
            <p>
              The Vercel Marketplace offers <a className={styles.technologyLink} href="https://vercel.com/marketplace/neon">Neon PostgreSQL <ExternalReferenceIcon /></a> and{' '}
              <a className={styles.technologyLink} href="https://vercel.com/marketplace/upstash">Upstash Redis and Vector <ExternalReferenceIcon /></a>.
              Get the Gemini, LlamaParse, and Firecrawl API keys from the providers you use and add them to your Vercel project’s environment variables.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.guideSection} id="local-setup" aria-labelledby="setup-title">
        <h2 id="setup-title">Set up the project</h2>
        <div className={styles.guideCopy}>
          <ol className={styles.steps}>
            <li>
              <strong>Install from a clean checkout.</strong>
              <pre className={styles.codeBlock}><code>{'git clone https://github.com/myowinthein/uni-desk.git\ncd uni-desk\nnpm ci\ncp .env.local.example .env.local'}</code></pre>
            </li>
            <li><strong>Configure services and prepare PostgreSQL.</strong> Set the <a href="#environment">environment variables</a>. Using the direct database owner connection, apply workspace migrations <code>001</code> through <code>006</code>, then <code>009</code> and <code>010</code> from <code>db/</code>. On an existing database, apply only outstanding migrations.</li>
            <li><strong>Set up the Super Admin.</strong> For a fresh setup or a move from environment-based admin sign-in, use the bootstrap instructions below. On a database with an existing Super Admin, apply only the outstanding admin schema migrations.</li>
            <li><strong>Start the app and add sample sources.</strong> Run <code>npm run dev</code> and open <code>http://localhost:3000</code>. Sign in at <code>/admin/login</code> and upload the CSV files from <code>public/samples/</code> under <strong>Sources</strong> before opening a new demo workspace.</li>
          </ol>
          <details className={styles.disclosure}>
            <summary>Bootstrap or migrate the Super Admin</summary>
            <div className={styles.detailBody}>
              <p>Temporarily set <code>ADMIN_USERNAME</code> and a SHA-256 <code>ADMIN_PASSWORD_HASH</code> in <code>.env.local</code>. Save the direct owner <code>WORKSPACE_DATABASE_URL</code> in a private file outside the checkout. Substitute its path below and preview the operation.</p>
              <pre className={styles.codeBlock}><code>node --env-file=.env.local --env-file=/path/to/owner.env scripts/migrate-super-admin.mjs</code></pre>
              <p>Review the preview and confirm the owner environment file points to the intended database before applying the migration.</p>
              <pre className={styles.codeBlock}><code>node --env-file=.env.local --env-file=/path/to/owner.env scripts/migrate-super-admin.mjs --apply</code></pre>
              <p>The script applies admin migrations <code>007</code> and <code>008</code> and copies the account and any existing passkeys. For passkeys, supply their original <code>ADMIN_PASSKEY_ORIGIN</code> or repeat <code>--passkey-origin &lt;origin&gt;</code> for each address. Password sign-in upgrades the migrated hash to salted Argon2id. After verifying sign-in, remove the bootstrap values from the local environment.</p>
              <p>If you use a separate PostgreSQL runtime role, grant it the required privileges on new tables and sequences. The dashboard migration adds <code>workspace_gemini_usage</code>, which needs <code>SELECT</code> and <code>INSERT</code>.</p>
            </div>
          </details>
          <p>On Vercel, set the variables in the project environment. For production-style testing locally, run <code>npm run build</code>, then <code>npm start</code>.</p>
          <p>Uni Desk is available under the <a href="https://github.com/myowinthein/uni-desk/blob/main/LICENSE">MIT License <ExternalReferenceIcon /></a>.</p>
        </div>
      </section>

      <section className={styles.guideSection} id="environment" aria-labelledby="environment-title">
        <h2 id="environment-title">Environment files</h2>
        <div className={styles.guideCopy}>
          <p>Copy the placeholders from <code>.env.local.example</code> and fill in the Git-ignored <code>.env.local</code>. Use separate development services to keep local actions from affecting deployed accounts and workspace data.</p>
          <dl className={styles.reference}>
            <div><dt><code>WORKSPACE_DATABASE_URL</code></dt><dd>PostgreSQL connection for temporary workspaces and Super Admin accounts.</dd></div>
            <div><dt><code>GEMINI_API_KEY</code></dt><dd>Access to the configured Gemini models. This key is used when there is no usable key saved in platform Settings.</dd></div>
            <div><dt><code>KV_REST_API_URL</code> and <code>KV_REST_API_TOKEN</code></dt><dd>Redis data access and event publishing. The <code>UPSTASH_REDIS_REST_URL</code> and <code>UPSTASH_REDIS_REST_TOKEN</code> aliases also work.</dd></div>
            <div><dt><code>REDIS_URL</code></dt><dd>TCP connection for live subscribers. Use the same Redis database as the REST connection.</dd></div>
            <div><dt><code>UPSTASH_VECTOR_REST_URL</code> and <code>UPSTASH_VECTOR_REST_TOKEN</code></dt><dd>Vector index endpoint and token for indexing and search.</dd></div>
          </dl>
          <p>Supply the Redis REST and Vector credentials for the production build as well as runtime.</p>
          <details className={styles.disclosure}>
            <summary>Settings for integrations and scheduled cleanup</summary>
            <div className={styles.detailBody}>
              <dl className={styles.reference}>
                <div><dt><code>GEMINI_SETTINGS_SECRET</code></dt><dd>A stable secret of at least 32 characters for encrypting Gemini keys saved in platform Settings.</dd></div>
                <div><dt><code>ADMIN_PASSKEY_ORIGIN</code></dt><dd>The exact site origin for admin passkey enrollment and sign-in. Use the deployed HTTPS origin or the local HTTP origin including its port.</dd></div>
                <div><dt><code>LLAMA_CLOUD_API_KEY</code></dt><dd>Server-side key for LlamaParse in both Sources views. CSV and Excel can be imported without it.</dd></div>
                <div><dt><code>FIRECRAWL_API_KEY</code></dt><dd>Server-side key for importing public websites into the platform catalog or a workspace library.</dd></div>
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
