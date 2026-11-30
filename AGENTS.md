# AGENTS.md

## Project Identity

Uni Desk (`uni-desk`) is an internal university-information chatbot with guest lead capture, Gemini answers using uploaded CSV/Excel data and web grounding, and an admin panel for human takeover.
Stack: Next.js 14 App Router, React 18, TypeScript, Gemini, Upstash Redis/Vector, ioredis, Vitest and Vercel. Guests have browser-local UUIDs rather than accounts.

## Project Config

- ship-method: direct
- git-auto-commit: true
- git-merge-strategy: squash
- readme-style: standard

## Dev Commands

- Setup: `npm install`; copy `.env.local.example` to `.env.local` and supply the required values.
- Run: `npm run dev` (port 3000). Production: `npm run build`, then `npm start`.
- Tests: `npm test`; focused chat tests: `npm test -- tests/api/chat.test.ts`. Watch and coverage: `npm run test:watch`, `npm run test:coverage`.
- Types: `npm run type-check`.
- `npm run lint` invokes Next's interactive setup because no ESLint configuration exists; configure lint before running it unattended.
- Required keys: `GEMINI_API_KEY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, Redis REST URL/token (`KV_REST_API_URL`/`KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`), `REDIS_URL`, and `UPSTASH_VECTOR_REST_URL`/`UPSTASH_VECTOR_REST_TOKEN`.
- Redis and Vector modules throw at import without their REST credentials. Tests use dummy environment values from `vitest.setup.ts` and mocked integrations.

## Architecture Pointers

- `lib/types.ts` owns session, message, source and lead contracts; `lib/redis.ts` owns storage keys.
- Two Redis transports are intentional: Upstash REST handles storage/publishing, while `lib/pubsub.ts` creates ioredis TCP subscribers. Both must reach the same Redis instance.
- `lib/sse.ts` wraps subscribers; `lib/use-event-source.ts` reconnects after three seconds. Session events carry full message arrays and mode; global events trigger list refetches.
- `app/api/chat/route.ts` persists the guest turn, queries vector context, selects grounding/prompts/models, calls Gemini and publishes the result.
- `lib/prompts.ts` owns chat prompts, displayed read-only in admin Settings. The summary route has its own inline prompt.
- `lib/vector.ts` chunks, indexes and queries sources. Admin source UI converts Excel through `lib/xlsx-utils.ts` before upload; row previews reconstruct content from vector metadata.
- `app/(user-area)/UserAreaContext.tsx` shares guest identity, lead status, sessions and `pendingSession` across chat/profile. Layout sends selections through it; the chat initialization ref prevents repeated resets.
- `app/chat/components/use-lead-form.ts` and `lead-form-data.ts` serve lead capture/profile editing; `app/(user-area)/profile/parsers.ts` depends on stored phone/intake formats.
- `app/admin/layout.tsx` owns global SSE, unread state and notifications. Session details own takeover, replies, typing and summaries.
- `lib/session-actions.ts` implements join/leave mode writes and both publications; other transition routes also write mode directly.
- `lib/message-limits.ts` owns the shared message limit; `MessageLengthHint.tsx` supplies composer feedback. `lib/ui-styles.ts`, `lib/use-theme.ts`, root layout and CSS variables coordinate shared UI.

## Domain Rules

- Modes are `ai | requested | human | ended`. Request-human changes only missing/AI mode to requested; admin join/leave/switch-ai force their target modes.
- In every non-AI mode, chat stores/publishes the guest message and returns `{ waiting: true }` without calling Gemini.
- Grounding requires education context from the current message and latest four guest turns, plus either no relevant vector chunks or a contact query. Standalone `uni` counts; contact keywords do not bypass the education gate.
- Excel conversion emits `# Sheet: <name>` CSV sections; vector chunks use `Sheet: <name>`. Preserve this ingestion/display contract.
- Vector chunks contain five non-overlapping data rows plus a repeated header. Queries default to six results and include scores `>= 0.4`. Deletion uses deterministic chunk IDs and stored `chunkCount`.
- Allowed/default model IDs live in `app/chat/constants.ts`. Unknown client models use the default. Chat and summary each try the selected model, then every other allowed model once, without exposing fallback.
- `sessionModelKey` stores the initially resolved chat model, not the fallback winner; summary reuses it when valid. Gemini history includes only the last 20 guest/AI messages, excluding admin messages.
- Message limits are 4,000 UTF-16 code units. Composers validate trimmed drafts; APIs measure the submitted string directly. Emoji may consume two units.
- The lead form is a UI gate. Client phone validation checks 6-15 digit-stripped characters; the server separately validates the combined country code/number.
- Phone is stored as `country-code number`; intake is `Month Year`. Lead email is lowercased and selected string fields are trimmed.
- Lead sort keys are allowlisted; invalid keys fall back to `submittedAt`. Filtering/sorting/pagination happen after loading all indexed leads.

## Hard Safety Rules

- Never print or commit real credentials, including `ADMIN_PASSWORD_HASH`, credential-bearing `REDIS_URL`, Redis REST tokens or Vector tokens.
- Every protected admin handler must call `verifyAdminToken`; middleware cookie presence is insufficient. Keep token checks on logout, switch-ai, source mutations and source row reads, and preserve existing guest-ID mismatch checks.
- Preserve SHA-256 admin-password verification and the 24-hour Redis-token and cookie lifetimes.
- SSE handlers must export `runtime = 'nodejs'`; their ioredis subscribers require Node.
- Preserve the global HTTP security headers in `next.config.js`.
- Do not run clear-data endpoints or `scripts/reindex-sources.mjs` as setup or verification. They delete data in configured Redis/Vector services; reindex removes existing vectors before reading replacement workbooks.

## Known Traps

- Guest UUIDs are identifiers, not account authentication. Guest reads rely on UUID knowledge; chat writes do not verify stored guest ownership.
- Request-human/end compare ownership only when both supplied and stored guest IDs exist. Omitting `guestId` skips the comparison; the guest End chat caller currently omits it.
- Guest UI offers Switch to AI, but its endpoint requires admin authentication, so ordinary guests receive 401.
- Guest UI blocks AI chat without uploaded sources, although the API can ground education queries without vector matches. Middleware redirects `/sources` to `/admin/sources`.
- Admin UI enables replies only in human mode, but the message API preserves an existing mode. Ended is not enforced as terminal by every route.
- Message and source lists use whole-array read/modify/write operations; concurrent writes can race. Redis conversations grow without automatic trimming.
- Chat quota and generic Gemini failures both return 503 with different text; summary failures return 500.
- Session clearing removes messages/mode/meta and guest indexes but leaves per-session model keys.
- Source filename deduplication is enforced by admin UI, not the upload API. Source-list GET is public; row reads require admin authentication.
- Theme state starts light until its effect runs; root layout applies stored dark mode before hydration. Preserve both pieces.
- Optimistic sidebar sessions need `mode`; guest/admin mode labels and colors are duplicated.
- Test the private Excel header helpers through `xlsxToCSV`. Reindex uses the same workbook converter and CSV chunker as the app. It needs a `sources/` directory with workbooks and Node support for importing TypeScript.
- Vercel config declares Next.js; provider deployment triggers/protection and environment isolation were not inspected. No repository CI workflow or active Git hook was found in this scan.

## Rules

When planning a change or review, consider both the public site and the admin workspace. Follow any scope limits the user specifies.

This project follows the rules shipped in agent-helm:

- `.claude/rules/git.md`
- `.claude/rules/safety.md`
- `.claude/rules/writing.md`
- `.claude/rules/design.md`
- `.claude/rules/interaction.md`

At the start of every session, read the rule files at the paths above and follow them.

<!-- last-reviewed: 712f98eb8348d325a2a96cca415d7c7fcb316858 -->
