import Image from 'next/image';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { publicPageMetadata } from '@/lib/public-site';
import styles from '../showcase.module.css';

export const metadata = publicPageMetadata('/developers', 'Developer guide | Uni Desk',
  'Run Uni Desk locally and trace how workspace sources become cited Gemini answers, with live handoff to staff.');

const commandGroups = [
  {
    title: 'Setup and development',
    commands: [
      ['npm run db:setup', 'Apply pending PostgreSQL migrations and create a Super Admin if needed.'],
      ['npm run dev', 'Start the development server on port 3000.'],
      ['vercel dev', 'Test chat title retries with the local queue broker.'],
      ['npm run capture:guide', <>
        Refresh the light and dark Guide screenshots from an isolated local demo. Before your first capture, run{' '}
        <code>npx playwright-core install chromium</code> or set <code>GUIDE_CHROME_PATH</code> to your Chrome executable.
      </>],
      ['npm run db:diagram', 'Refresh the database schema diagram after editing migrations.'],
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
      ['npm test -- tests/api/workspace-conversation', 'Run workspace chat API tests.'],
      ['npm run test:watch', 'Rerun tests as files change.'],
      ['npm run test:coverage', 'Generate a coverage report.'],
      ['npm run type-check', 'Check TypeScript without emitting JavaScript.'],
      ['npm run lint', 'Open Next.js’s interactive ESLint setup in a fresh checkout.'],
    ],
  },
] as const;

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
        <h1 id="developer-title">Uni Desk developer guide</h1>
        <p className={styles.lede}>
          Set up Uni Desk locally and see how it creates temporary workspaces, imports sources, and connects student chat to the staff console.
        </p>
        <nav className={styles.contents} aria-label="Developer guide sections">
          <a href="#answer-pipeline">AI pipeline</a>
          <a href="#database-schema">Database schema</a>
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
              <strong>Import sources.</strong> When configured, LlamaParse reads CSV, Excel, and PDF uploads, with a built-in fallback for CSV and Excel. Firecrawl imports public pages as Markdown.
            </li>
            <li>
              <strong>Index the content.</strong> Neon PostgreSQL stores the imported content, and Upstash Vector indexes excerpts. Vercel hosts the app, and Vercel Queues retry indexing jobs.
            </li>
            <li>
              <strong>Answer with citations.</strong> Keyword and semantic search find evidence. Opening questions on course length or placement years can reuse a cited reply from the same workspace. Otherwise, Gemini answers.
            </li>
            <li>
              <strong>Hand off to staff.</strong> Upstash Redis keeps the student and staff views in sync so staff can follow the chat and take over when needed.
            </li>
          </ol>
          <details className={styles.disclosure} name="answer-pipeline-diagrams">
            <summary>Import sources</summary>
            <div className={styles.detailBody}>
              <Image
                className={styles.dataFlowDiagram}
                src="/source-data-flow.svg"
                alt="CSV and Excel uploads use LlamaParse or the built-in importer. PDFs require LlamaParse. Staff review pages fetched by Firecrawl. PostgreSQL stores sources, and Upstash Vector indexes excerpts in the background."
                width={426}
                height={612}
              />
            </div>
          </details>
          <details className={styles.disclosure} name="answer-pipeline-diagrams">
            <summary>Answer a student question</summary>
            <div className={styles.detailBody}>
              <Image
                className={styles.dataFlowDiagram}
                src="/answer-data-flow.svg"
                alt="PostgreSQL saves the question. Keyword search and Upstash Vector matches help select workspace evidence. Uni Desk checks the cache for eligible questions and uses Gemini when there is no usable reply. Uni Desk checks citations, saves the reply in PostgreSQL, and notifies both views through Redis."
                width={376}
                height={1004}
              />
            </div>
          </details>
        </div>
      </section>

      <section className={styles.guideSection} id="database-schema" aria-labelledby="database-schema-title">
        <h2 id="database-schema-title">Database schema</h2>
        <div className={styles.guideCopy}>
          <p>
            Each build generates this diagram from the{' '}
            <a className={styles.technologyLink} href="https://github.com/myowinthein/uni-desk/tree/main/db">PostgreSQL migrations <ExternalReferenceIcon /></a>.
          </p>
          <details className={styles.disclosure}>
            <summary>Entity relationship diagram</summary>
            <div className={styles.detailBody}>
              <p>PK marks a primary key. FK marks a foreign key. A circle means optional, a bar means one, and a crow’s foot means many.</p>
              <p><a href="/database-schema.svg">Open full-size diagram</a></p>
              <div className={styles.schemaDiagramViewport} role="region" aria-label="Scrollable database diagram" tabIndex={0}>
                <img src="/database-schema.svg" loading="lazy" decoding="async"
                  alt="Uni Desk PostgreSQL diagram showing tables, columns, and foreign keys." />
              </div>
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
              <TechnologyRow name="Upstash Vector" href="https://upstash.com/docs/vector/overall/getstarted">Finds relevant excerpts and matches similar questions for the answer cache.</TechnologyRow>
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
              <TechnologyRow name="PostgreSQL" href="https://www.postgresql.org/docs/">Stores workspace and admin data with built-in text search.</TechnologyRow>
              <TechnologyRow name="Neon" href="https://neon.com/docs/postgres/overview">Runs the production PostgreSQL database.</TechnologyRow>
              <TechnologyRow name="Upstash Redis" href="https://upstash.com/docs/redis/overall/getstarted">Stores admin sessions and sources, caches replies, and publishes updates.</TechnologyRow>
              <TechnologyRow name="ioredis" href="https://github.com/redis/ioredis">Receives Redis events over TCP for live updates.</TechnologyRow>
            </dl>
          </div>
          <div>
            <h3>Background jobs</h3>
            <dl className={styles.technologyList}>
              <TechnologyRow name="Vercel Queues" href="https://vercel.com/docs/queues">Runs and retries jobs for chat titles and source indexing.</TechnologyRow>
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
              <p>Enter the direct PostgreSQL owner URL. If local and production share a database, setup can change production data. Review the target database and migration plan before confirming.</p>
              <p><a href="#database-schema">View the database schema</a></p>
            </li>
            <li>
              <strong>Start Uni Desk.</strong>
              <pre className={styles.codeBlock}><code>npm run dev</code></pre>
              <p>Open <code>http://localhost:3000</code> for the Guide or <code>http://localhost:3000/admin</code> for Super Admin.</p>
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
              <div>
                <dt><code>KV_REST_API_URL</code> and <code>KV_REST_API_TOKEN</code></dt>
                <dd>
                  Redis REST endpoint and authentication token for data access and event publishing.
                  <br />
                  The <code>UPSTASH_REDIS_REST_URL</code> and <code>UPSTASH_REDIS_REST_TOKEN</code> aliases also work.
                </dd>
              </div>
              <div><dt><code>REDIS_URL</code></dt><dd>TCP connection for live updates. Point it to the same Redis instance as the REST connection.</dd></div>
              <div><dt><code>UPSTASH_VECTOR_REST_URL</code> and <code>UPSTASH_VECTOR_REST_TOKEN</code></dt><dd>Vector index endpoint and authentication token for indexing and search.</dd></div>
            </dl>
            <details className={styles.disclosure}>
              <summary>Optional variables</summary>
              <div className={styles.detailBody}>
                <dl className={styles.reference}>
                  <div><dt><code>LLAMA_CLOUD_API_KEY</code></dt><dd>When set, Uni Desk uses LlamaParse for CSV, Excel, and PDF imports. CSV and Excel can fall back to the built-in importer. PDF imports require this key.</dd></div>
                  <div><dt><code>FIRECRAWL_API_KEY</code></dt><dd>Enables public website imports into the shared source catalog or a workspace library.</dd></div>
                  <div><dt><code>GEMINI_SETTINGS_SECRET</code></dt><dd>Use a secret of at least 32 characters to encrypt Gemini keys saved in Settings.</dd></div>
                  <div><dt><code>ADMIN_PASSKEY_ORIGIN</code></dt><dd>The exact site origin for admin passkey enrollment and sign-in. Use the deployed HTTPS origin or the local HTTP origin including its port.</dd></div>
                  <div><dt><code>CRON_SECRET</code></dt><dd>Set this in Vercel Production to authenticate the daily workspace cleanup job at <code>/api/workspace/cleanup</code>.</dd></div>
                </dl>
              </div>
            </details>
          </div>

          <div>
            <h3>Where to set them</h3>
            <dl className={styles.reference}>
              <div><dt>Local development</dt><dd>Set the values for localhost in <code>.env.local</code>. Git ignores this file.</dd></div>
              <div><dt>Production on Vercel</dt><dd>In your project, open <strong>Settings → Environment Variables</strong> and select <strong>Production</strong>.</dd></div>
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
