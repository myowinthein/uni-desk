# <img src="./app/icon.png" width="32" height="32" alt=""> Uni Desk

University Q&A showcase with AI answers and live staff handoff.

Uni Desk shows how Gemini, source retrieval, and live staff handoff work together in a university chatbot. I use this project to evaluate new integrations that could improve answer quality, make sources easier to verify, or help staff support students.

The demo uses Next.js 14, React 18, and TypeScript. PostgreSQL stores workspace profiles and chats. Upstash Redis stores admin sessions and the shared source catalog and supports live updates. Upstash Vector provides retrieval within each workspace.

[Visit the Uni Desk showcase](https://uni-desk.myowin.dev/).

## Table of Contents

- [Install](#install)
- [Usage](#usage)
- [Development](#development)
- [Limitations and data handling](#limitations-and-data-handling)
- [Contributing](#contributing)
- [License](#license)

## Install

### Dependencies

- Node.js 22.x, version 22.12 or later, and npm. This meets the Node 22 requirements of the locked development tools.
- A Gemini API key with access to the models configured in [the model allowlist](app/chat/constants.ts).
- Redis REST credentials and a TCP connection URL for the same Redis database.
- An Upstash Vector REST endpoint and token for text indexing and retrieval.
- PostgreSQL for the Super Admin account, passkeys, and temporary workspaces.

From a local checkout:

```sh
npm install
cp .env.local.example .env.local
```

Fill in `.env.local` using the keys in [the environment template](.env.local.example):

| Key | Purpose |
| --- | --- |
| `WORKSPACE_DATABASE_URL` | PostgreSQL connection for admin authentication and workspace data |
| `GEMINI_API_KEY` | Gemini answer and summary generation |
| `KV_REST_API_URL` | Redis REST endpoint |
| `KV_REST_API_TOKEN` | Redis REST authentication |
| `REDIS_URL` | Redis TCP connection for live-update subscribers |
| `UPSTASH_VECTOR_REST_URL` | Vector index endpoint |
| `UPSTASH_VECTOR_REST_TOKEN` | Vector index authentication |

The Redis REST client also accepts `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` instead of the corresponding `KV_*` keys. Redis and Vector credentials are required when their modules load, including during a production build.

Keep credential values in the local environment file. The Redis REST connection publishes events; the TCP connection subscribes to them, so both must target the same database.

Uni Desk's Neon setup uses one database with separate pooled runtime credentials in `.env.local` and Vercel Production. Local actions can affect live data while the database is shared.

For a new database, apply workspace migrations `001` through `006`, then `009` through `011`, from `db/` in order. Use the direct database owner connection for migrations. To bootstrap or migrate the admin account, temporarily supply `ADMIN_USERNAME` and the SHA-256 `ADMIN_PASSWORD_HASH` in the private environment file. For the migration commands, put the owner `WORKSPACE_DATABASE_URL` in a private environment file outside the checkout and load it after `.env.local`:

```sh
node --env-file=.env.local --env-file=/path/to/owner.env scripts/migrate-super-admin.mjs
node --env-file=.env.local --env-file=/path/to/owner.env scripts/migrate-super-admin.mjs --apply
```

The first command previews the operation. The second applies admin migrations `007` and `008`, copies the credentials into PostgreSQL, and preserves existing Redis sessions. Existing passkeys are copied with their original user handles. Supply their original `ADMIN_PASSKEY_ORIGIN`, or repeat `--passkey-origin <origin>` for multiple addresses. The migration refuses to overwrite a different existing account. Databases with an existing admin account need only unapplied schema migrations, including `008-super-admin-sessions.sql`. When migrations add tables or sequences, grant the runtime roles the privileges the app needs on those objects.

After verifying sign-in, remove the bootstrap username and password hash from the environment. Remove production copies only after deploying the migrated code. Runtime authentication reads PostgreSQL, and the next successful password login upgrades the migrated SHA-256 hash to salted Argon2id. Local and production share the admin account when they connect to the same database.

## Usage

Start the development server:

```sh
npm run dev
```

Workspace chat titles use Vercel Queues. To test title retries locally, run `vercel dev` with Vercel CLI 59.26.0 or later for its local queue broker. The deployed worker uses Vercel's built-in authentication.

Open [admin login](http://localhost:3000/admin/login) and sign in with the account migrated into PostgreSQL. Admin sessions expire after 24 hours and remain stored in Redis.

Under **Settings → Account & security**, change your username or password, manage passkeys, and sign out other sessions. Changing your username keeps your sessions active. Changing your password requires your current password and signs out other sessions. To sign out other sessions directly, confirm the action.

1. Start a demo workspace from [Uni Desk](http://localhost:3000). It opens in Student View with fictional student details.
2. Ask a question about a university, program, or admissions. Use the chat controls to choose a model, request staff assistance, or summarize a chat.
3. Switch to **Staff View** to reply to students, manage the roster, or upload sources. Open **Chats** to take over a chat.
4. Use **Sources** in the Super Admin console to manage the catalog copied into new demo workspaces.

For a production server:

```sh
npm run build
npm start
```

The repository includes a Vercel framework declaration. Deployment credentials, triggers and access protection must be configured separately.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Vitest suite |
| `npm test -- tests/api/workspace-conversations.test.ts` | Run the chat-route tests |
| `npm run test:watch` | Watch tests |
| `npm run test:coverage` | Generate coverage reports |
| `npm run type-check` | Check TypeScript without emitting JavaScript |

Tests use dummy environment values from `vitest.setup.ts` and mocked integrations. No ESLint configuration is checked in; `npm run lint` starts Next's interactive setup.

Project boundaries and implementation contracts are documented in [AGENTS.md](AGENTS.md). Workspace chat and summary instructions live in [lib/prompts.ts](lib/prompts.ts).

## Limitations and data handling

- Use fictional student details and public or sample sources.
- Messages are limited to 4,000 UTF-16 code units. Some characters, including many emoji, count as two units.
- Live updates require a working Redis TCP subscription as well as the REST connection.
- Super Admin can remove individual entries under **Sources**. Existing workspaces keep their copies.

## Contributing

Use the repository's [issue chooser](https://github.com/myowinthein/uni-desk/issues/new/choose) for bug reports or feedback. Reports are public; remove credentials, student details, private chats and confidential source data. Pull-request acceptance and contribution requirements are not documented in this repository.

## License

Uni Desk is licensed under the [MIT License](LICENSE). © 2026 Myo Win Thein.

## Temporary Education Workspaces

Open /workspace to try Student View and the staff console without email registration. Each browser receives an HttpOnly token, with only its SHA-256 hash stored in PostgreSQL. A workspace starts with a fictional education organization and copies the enabled Super Admin source catalog, lasts one hour, and can be extended to a maximum of four hours. End workspace hard-deletes its records and vector namespace. The confirmation also offers the option to open a new workspace.

Apply workspace migrations `001` through `006`, then `009` through `011`, from `db/` in order. Existing databases need only unapplied migrations. The admin migration command applies `007` and `008` separately. Set `WORKSPACE_DATABASE_URL` and `CRON_SECRET` for the daily Vercel cleanup job. Expired access is rejected immediately. Physical deletion runs daily and during new visits. Cleanup retries safely when Vector is unavailable. The previous email sign-in URL redirects to the temporary flow.

The staff dashboard reads workspace activity from PostgreSQL. Migration `010-workspace-dashboard.sql` starts recording the model that answered, Gemini request and token usage, original upload sizes, and extension times. Grant the runtime role `SELECT` and `INSERT` on `workspace_gemini_usage` if it differs from the migration owner. Earlier activity still contributes to counts, with unavailable details shown separately.

Migration `011-workspace-vector-jobs.sql` enables durable indexing and Vector cleanup for new source changes. Grant the runtime roles `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `workspace_vector_job`. PostgreSQL keyword search remains available while Vector jobs retry. The worker logs the job ID and failure category when a job needs operator attention.


For a fresh installation, upload [Discover Uni](public/samples/discover-uni.csv) and [U.S. College Scorecard](public/samples/college-scorecard.csv) in Super Admin → Sources.

In Staff View → Sources, assign a file to one institution or include an Institution column for multi-institution data. The default sample contains 36 courses selected and reformatted on 2 December 2026 from the [HESA Discover Uni dataset](https://www.hesa.ac.uk/data-and-analysis/discover-uni-dataset), available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The catalog also includes a 15-college sample from the [2 November 2026 U.S. College Scorecard release](https://collegescorecard.ed.gov/data/) to compare costs and outcomes at U.S. institutions. Student View retrieves and cites rows by institution. Super Admin can pause a catalog source to keep it out of new workspaces. Workspace Staff can add up to five sources, and all sources in the workspace library are available to student chat. Both Sources views use LlamaParse by default for CSV, Excel and PDF uploads when `LLAMA_CLOUD_API_KEY` is configured. CSV and Excel use the built-in importer when LlamaParse is unavailable or the upload exceeds its limits. PDF imports require LlamaParse. In Staff View → Students, add or edit up to three fictional students. Student View lets you switch between them, with separate profiles and chat lists. The Staff inbox shows the student name on each chat.

The private staff console opens in Platform mode. Use **View workspace** to inspect an active workspace, then **Assist as staff** to act on it. The session stays scoped to that workspace. The student and staff demos use the same temporary workspace cookie, so opening Staff View requires no second sign-in.

To configure a Gemini key in Settings, set a per-environment `GEMINI_SETTINGS_SECRET` of at least 32 characters. Keep it stable to preserve access to previously saved keys. The environment key remains available when there is no usable saved key. Set `ADMIN_PASSKEY_ORIGIN` to the exact canonical HTTPS origin (or `http://localhost:<port>` for local testing), then enroll a passkey under **Settings → Account & security** after signing in with the admin password.
