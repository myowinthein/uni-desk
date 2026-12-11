# AGENTS.md

## Project Identity

Uni Desk (`uni-desk`) is a university Q&A demo. Visitors open a temporary workspace and switch between Student and Staff views to ask source-backed questions, import data, and hand chats over to staff. Super Admin manages the shared catalog and monitors workspace activity.
Stack: Next.js 14 App Router, React 18, TypeScript, PostgreSQL, Gemini, Upstash Redis/Vector, ioredis, LlamaParse, Firecrawl, Vitest, and Vercel.

## Project Config

- ship-method: direct
- git-auto-commit: true
- git-merge-strategy: squash
- readme-style: custom

## Dev Commands

- Setup: `npm ci`, copy `.env.local.example` to `.env.local`, then fill the runtime credentials. Run `npm run db:setup` with the direct PostgreSQL owner URL to review and apply migrations. Run `npm run db:setup -- --help` for preview and legacy Super Admin import options.
- Add a new numbered SQL file under `db/` for schema changes. Setup checks applied filenames and checksums. `npm run dev` and `npm run build` regenerate the Developer guide’s schema diagram from those files using an isolated PGlite database.
- Run: `npm run dev` (port 3000). Production build: `npm run build`, then `npm start`. Use `vercel dev` to test local queue delivery.
- Tests: `npm test`. Focused chat API tests: `npm test -- tests/api/workspace-conversation`. Types: `npm run type-check`. `npm run lint` opens interactive Next.js setup because no ESLint configuration is checked in.
- Configure `WORKSPACE_DATABASE_URL`, Gemini, Redis REST and TCP, and Upstash Vector from `.env.local.example`. The template also lists keys for LlamaParse, Firecrawl, passkeys, Gemini key storage, and cron.
- Run `npm run capture:guide` to regenerate Guide screenshots after workspace UI changes that affect the walkthrough. It starts isolated local PostgreSQL and Redis and uses a fixed example reply. Capture requires `initdb`, `postgres`, `redis-server`, and `cwebp` on your path and a Chromium browser.

## Architecture Pointers

- `app/(showcase)/` owns the public Guide, Developers page, and legal pages. `app/workspace/` owns the demo. `app/admin/` owns the platform console and reuses Staff view when inspecting a workspace.
- `lib/workspace/http.ts` resolves the active workspace and support scope. `temporary.ts` owns the cookie, lifecycle, and starter data. `db.ts` wraps PostgreSQL reads and transactions.
- `app/api/workspace/conversations/[id]/route.ts` coordinates messages and transitions. `lib/workspace/conversations.ts` owns persistence, request IDs, and revisions. `answer.ts` and `sources.ts` retrieve evidence and validate Gemini answers. `lib/prompts.ts` holds shared prompts.
- Keep supported Gemini IDs in `lib/gemini-models.ts`. The first entry is the built-in default. Super Admin can save a platform default in PostgreSQL, and workspace and chat preferences can override it. A Gemini API key saved in Settings is encrypted in Redis. The environment key is the fallback.
- `lib/source-catalog*.ts` owns the shared Redis catalog. Workspace sources and rows live in PostgreSQL. `lib/website-import.ts` shares the Firecrawl import and review flow between the catalog and workspace sources.
- Redis REST handles storage and publishing. ioredis TCP handles subscriptions and must point to the same Redis instance. Workspace SSE events tell clients what to refresh. PostgreSQL remains the source of truth for workspace state.
- `vercel.json` configures the title and Vector queues and the daily cleanup job. Durable Vector work is recorded in `workspace_vector_job` alongside source changes. Review the runtime role’s privileges when adding migrations.

## Domain Rules

- The temporary cookie authorizes both demo views. PostgreSQL stores its token hash and rejects expired access. Workspaces start at one hour and extend in one-hour increments up to four hours. Keep the expected-expiry check so retrying an extension does not grant another hour.
- The primary student uses the profile and a null conversation student ID. Additional students have their own chat lists. Student names are unique within a workspace, ignoring case. Removing the primary student promotes the next student and preserves that student’s chats. `lib/workspace/contracts.ts` defines the three-student, five-added-source, and 40-chat workspace limits.
- Generated organization names skip names in use by active workspaces, with a short workspace ID suffix when all base names are taken. Workspace creation serializes name allocation. Manually entered organization names may repeat.
- Only student messages in `ai` mode generate an answer. Staff replies require `human` mode. Ended chats reject new messages until explicitly resumed. Keep the 4,000 UTF-16-unit limit in the composer and API.
- Save the student question before generating an answer. The request ID deduplicates sends. Save an answer only while the workspace is active and its chat is still in AI mode at the same revision. Changing the conversation model must not invalidate an in-flight answer.
- Use workspace evidence for answers. Vector matches are resolved against current PostgreSQL source rows, with keyword retrieval available during a Vector outage. Firecrawl imports pages into the library. It does not perform live search for an answer.
- The workspace answer cache can reuse a complete cited reply for eligible opening questions about course length or placement years after checking current evidence. A cache miss or outage uses the normal Gemini flow.
- Catalog entries with parsed sheets seed new workspaces automatically. Entries pending removal are excluded. Catalog edits do not change existing copies. Inherited sources are read-only and do not count toward the five-source limit. LlamaParse is the default when configured. CSV and Excel can fall back to the built-in importer, and PDFs require LlamaParse.
- Derive Student chat suggestions from each source’s saved content and refresh them when the workspace source library changes.

## Behavior Rules

- Keep the public Guide focused on trying the demo from Student and Staff views. Put Super Admin setup and operational detail in the Developer guide.
- For top-level navigation, reserve the filled background for the current page and use text color for hover. Focused invalid fields use a thicker red outline flush with the error border.

## Hard Safety Rules

- Never print or commit real credentials, password hashes, tokens, or credential-bearing connection URLs. Local and production can share a PostgreSQL database. Check the target before any migration or data-changing operation.
- Keep handler-level verification for protected admin and catalog routes. Middleware only checks cookie presence. Use `withWorkspace` for workspace scope and same-origin checks. Super Admin support writes require an active workspace and a short-lived assist grant bound to the admin session and workspace.
- Preserve the 24-hour admin session and cookie lifetime, PostgreSQL session-version checks, and passkey origin and single-use challenge checks. Legacy SHA-256 hashes are accepted for migration and upgraded to Argon2id on successful sign-in.
- Preserve Node.js runtime for ioredis-backed SSE and the global HTTP security headers in `next.config.js`.
- Do not run catalog clear, workspace cleanup, or account deletion as setup or verification. Workspace deletion and Vector jobs share an owner lock. Before deleting PostgreSQL records, verify removal of the source namespace if the workspace uploaded sources and its answer cache if it used one.

## Known Traps

- `app/chat/` holds shared chat components. The standalone guest chat, lead form, and leads API have been retired.
- Distinguish data-store outages from expired sessions. Retry marked database reads and bounded Redis reads, and reconcile an uncertain write before repeating it.
- Student and Staff snapshots are scoped to a server-verified workspace. Preserve cache invalidation on expiry and workspace changes, and prevent an older read from overwriting a newer event or write.
- The platform source list GET is public. Mutations and row previews require admin verification. Legacy Vector-only catalog entries still use deterministic chunk IDs and the `Sheet:` preview format. Built-in Excel conversion still emits `# Sheet:` markers.
- Keep the pre-hydration theme initializer and the shared `useTheme` store aligned. The Guide selects light and dark captures from that same theme.
- No GitHub Actions workflow is checked in. Tests use dummy environment values in `vitest.setup.ts` and mock integrations. Check provider deployment settings separately when publishing.

## Rules

When planning a change or review, consider both the public site and the admin workspace. Follow any scope limits the user specifies.

This project follows the rules shipped in agent-helm:

- `.claude/rules/git.md`
- `.claude/rules/safety.md`
- `.claude/rules/writing.md`
- `.claude/rules/design.md`
- `.claude/rules/interaction.md`

At the start of every session, read the rule files at the paths above and follow them.

<!-- last-reviewed: bdcc50fa0fe052ab4f5cf00183648bd37e630edd -->
