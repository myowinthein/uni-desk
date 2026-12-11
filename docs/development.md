# Uni Desk development notes

For prerequisites, local setup, environment variables, and the command reference, see the [Developer guide](https://uni-desk.myowin.dev/developers).

## Local development and deployment

- Use Node.js 22 and npm. Copy the [environment template](../.env.local.example) to `.env.local` and fill in the values there.
- Use the same Redis instance for REST and TCP. REST handles data access and event publishing. The TCP connection delivers live updates to subscribers.
- Workspace chat titles use Vercel Queues. Run `vercel dev` with Vercel CLI 59.26.0 or later to test title retries through its local queue broker. The deployed worker uses Vercel's built-in authentication.
- Run `npm test` for the Vitest suite and `npm run type-check` for TypeScript. Tests use dummy credentials and mocked integrations. `npm run lint` starts the interactive ESLint setup because the repository has no ESLint configuration.
- Use `npm run build` followed by `npm start` to run a production build locally. Vercel deployment credentials and access settings are configured separately.

## PostgreSQL setup

Use a pooled runtime connection for `WORKSPACE_DATABASE_URL` in `.env.local` and Vercel Production. Uni Desk's deployment uses separate runtime credentials for local and production access to one Neon database. Local actions can affect production data when the environments share a database.

Run `npm run db:setup` from an interactive terminal and enter the direct PostgreSQL owner URL. Review the database and migration plan before confirming. Setup discovers numbered SQL files in [`db/`](../db/), applies pending migrations in order, and records their checksums in `uni_desk_migrations`. It recognizes known schema from before the migration history and stops for review if that schema is partial or out of order. It asks for a username and password when no Super Admin account exists.

To preview the plan, set the direct owner `WORKSPACE_DATABASE_URL` in a private file outside the checkout. Keep the runtime connection in `.env.local`.

```sh
npm run db:setup -- --preview --owner-env /path/to/owner.env
```

If the runtime role differs from the migration owner, grant it the required privileges on newly created tables and sequences. Dashboard metrics added in [migration 010](../db/010-workspace-dashboard.sql) require `SELECT` and `INSERT` on `workspace_gemini_usage`. Earlier activity still contributes to totals when some details are unavailable. Durable Vector jobs added in [migration 011](../db/011-workspace-vector-jobs.sql) require `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `workspace_vector_job`. PostgreSQL keyword search remains available when Vector jobs retry.

[Migration 013](../db/013-workspace-primary-student.sql) lets staff remove the primary student when another student remains. The runtime role needs `DELETE` on `workspace_conversation` and `UPDATE` on `workspace_conversation.student_id` and `workspace_profile.primary_student_id` for the transfer.

### Import a legacy Super Admin

For an installation using environment-based admin sign-in, add the legacy `ADMIN_USERNAME` and SHA-256 `ADMIN_PASSWORD_HASH` to the private owner file. Set the legacy Redis REST credentials in `.env.local` or the owner file. Supply the original `ADMIN_PASSKEY_ORIGIN` or repeat `--passkey-origin <origin>` for each additional address.

```sh
npm run db:setup -- --preview --import-legacy-admin --owner-env /path/to/owner.env
npm run db:setup -- --import-legacy-admin --owner-env /path/to/owner.env
```

The import copies passkeys with their original user handles, preserves Redis sessions, and refuses to overwrite a different account. After deploying PostgreSQL-backed authentication and verifying sign-in, remove the legacy admin credentials. The first successful password login upgrades the imported SHA-256 hash to Argon2id.

## Operate the demo

A new workspace starts with fictional student details and copies enabled catalog sources that have parsed rows. Student and Staff views share one hour of access, which can be extended up to four hours total.

Access ends at expiry. The daily Vercel job and new workspace creation both trigger cleanup of expired workspaces. Set `WORKSPACE_DATABASE_URL` and `CRON_SECRET` for the daily job. If Vector cleanup fails, Uni Desk keeps the workspace records so cleanup can retry. To remove a workspace early, choose **End workspace**. The confirmation offers an option to start a new one afterward.

Staff can manage up to three fictional student profiles. Student view keeps each profile's chat list separate. The Staff inbox shows the student on each chat. Chat messages have a limit of 4,000 UTF-16 code units.

Open [Super Admin](http://localhost:3000/admin) to maintain the shared catalog and inspect active workspaces. **View workspace** opens an inspection view. **Assist as staff** scopes the staff session to that workspace. Admin sessions are stored in Redis and expire after 24 hours.

Under **Settings → Account & security**, change account credentials, manage passkeys, and sign out other sessions. A username change keeps sessions active. A password change requires the current password and signs out other sessions. Set `ADMIN_PASSKEY_ORIGIN` to the exact deployed HTTPS origin or local HTTP origin and port before enrolling a passkey.

To enable saving a Gemini key in Settings, set `GEMINI_SETTINGS_SECRET` to at least 32 characters. Keep it stable so previously saved keys can be decrypted. The environment key is available as a fallback.

Manage the available models and the platform default under **Super Admin → Settings → Gemini**. Each model has a Gemini API model ID and a display name. If a model is removed, affected chats inherit the workspace default and affected workspaces inherit the platform default. Test a model in Settings to check access with your Gemini key.

### Semantic answer cache

The cache uses the existing Upstash Redis and Vector connections. [Migration 012](../db/012-workspace-answer-cache.sql) adds the cleanup marker. The runtime role needs `SELECT` and `UPDATE` on `workspace_temporary_session`, including the new column if privileges are column-specific.

The cache can reuse a complete, cited answer to an opening question about course length or placement-year availability when the student names the course and institution. Retrieval still runs. Reuse requires the same workspace, fact, evidence, and reply model. On a cache miss or outage, Gemini generates a fresh answer from the retrieved evidence. Redis expires answers by the workspace deadline, and workspace cleanup removes their Redis and Vector entries.

Filter runtime logs for `Workspace answer cache` to inspect hit rates, outages, and lookup latency. Lookups and writes share the existing Upstash quotas with source retrieval and indexing.

## Source catalog and sample data

For a fresh installation, add the [Discover Uni sample](../public/samples/discover-uni.csv) and [U.S. College Scorecard sample](../public/samples/college-scorecard.csv) under **Super Admin → Sources**. Pausing or removing a shared source affects new workspaces. Existing workspaces retain their copies.

Workspace staff can add up to five sources beyond the starter sources. If a file covers one institution, use the institution field. If it covers several, add an `Institution` column to each sheet and fill it in for every data row. The chatbot can use the sources in the workspace library.

Set `LLAMA_CLOUD_API_KEY` to use LlamaParse for CSV, Excel, and PDF imports. CSV and Excel can fall back to the built-in importer. PDF imports require LlamaParse. Set `FIRECRAWL_API_KEY` to import public web pages.

The Discover Uni sample contains 36 courses selected and reformatted on 2 December 2026 from the [HESA Discover Uni dataset](https://www.hesa.ac.uk/data-and-analysis/discover-uni-dataset), available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The 15-college sample uses the 2 November 2026 [U.S. College Scorecard release](https://collegescorecard.ed.gov/data/).

## Capture the Guide screenshots

On macOS or Linux, have `initdb`, `postgres`, `redis-server`, and `cwebp` on your path. Install Chromium for Playwright once, then run the capture command.

```sh
npx playwright-core install chromium
npm run capture:guide
```

To use an existing Chrome installation, set `GUIDE_CHROME_PATH` to its executable. The command opens Student and Staff views with sample datasets, a fixed example reply, and seeded dashboard activity in a temporary local workspace. After all steps complete, it refreshes the light and dark WebP screenshots in [`public/guide/`](../public/guide/), including the responsive thumbnails and full-resolution images for the screenshot viewer. Capture uses an isolated PostgreSQL database and Redis instance with no cloud credentials.
