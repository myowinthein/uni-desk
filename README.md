# <img src="./app/icon.png" width="32" height="32" alt=""> Uni Desk

University Q&A showcase with AI answers and live staff handoff.

Uni Desk shows how Gemini, vector retrieval from uploaded spreadsheets, and web grounding work together in a university chatbot. I use this project to evaluate new integrations that could improve answer quality, make sources easier to verify, or help staff support students.

The demo uses Next.js 14, React 18, and TypeScript. Upstash Redis stores conversations and supports live updates, and Upstash Vector provides retrieval.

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

For a new database, apply workspace migrations `001` through `006`, then `009` and `010`, from `db/` in order. Use the direct database owner connection for migrations. To bootstrap or migrate the admin account, temporarily supply `ADMIN_USERNAME` and the SHA-256 `ADMIN_PASSWORD_HASH` in the private environment file. For the migration commands, put the owner `WORKSPACE_DATABASE_URL` in a private environment file outside the checkout and load it after `.env.local`:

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

Under **Settings → Account & security**, change your username or password, manage passkeys, and sign out other sessions. Changing your password requires your current password. Saving a new username or password signs out other sessions and keeps your current session active. To sign out other sessions directly, confirm the action. Revoked sessions stop receiving live admin chat updates.

1. Open **Sources** and upload a CSV or Excel workbook (`.csv`, `.xlsx` or `.xls`) containing university information. CSV input should have a header row followed by data rows; Excel conversion processes sheets separately.
2. Open [guest chat](http://localhost:3000/chat), fill in the form with fictional details, and ask about the uploaded information. Uni Desk saves a guest ID in your browser to load your conversations on later visits.
3. Use the chat controls to choose a model, request human assistance or generate a conversation summary. Education-related questions can use web grounding when local context is missing or contact information is requested.
4. In the admin **Chats** view, open the conversation and select **Take over chat** to reply. Leaving returns it to AI mode. Guest messages remain stored while a human is requested or handling the conversation.
5. Use **Leads** to search and export captured leads as CSV, JSON or Excel. The guest **Profile** page edits the same lead information.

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
| `npm test -- tests/api/chat.test.ts` | Run the chat-route tests |
| `npm run test:watch` | Watch tests |
| `npm run test:coverage` | Generate coverage reports |
| `npm run type-check` | Check TypeScript without emitting JavaScript |

Tests use dummy environment values from `vitest.setup.ts` and mocked integrations. No ESLint configuration is checked in; `npm run lint` starts Next's interactive setup.

Project boundaries and implementation contracts are documented in [AGENTS.md](AGENTS.md). Guest and workspace chats share the core answer and summary instructions in [lib/prompts.ts](lib/prompts.ts).

## Limitations and data handling

- This is an internal demo. Browser-local guest UUIDs identify records; they do not provide account authentication. Treat lead details and conversation identifiers as sensitive.
- The guest interface requires an uploaded source before AI chat, even though the API supports education grounding without a matching vector chunk.
- The guest **Switch to AI** control calls an admin-protected endpoint and returns 401 for ordinary guests.
- Messages are limited to 4,000 UTF-16 code units. Some characters, including many emoji, count as two units.
- Live updates require a working Redis TCP subscription as well as the REST connection.
- Admin **Settings** can clear sessions, sources or leads in the configured services. These are destructive actions.
- `scripts/reindex-sources.mjs` deletes existing source vectors before reading replacement workbooks from `sources/`. It is not a setup or verification command.

## Contributing

Use the repository's [issue chooser](https://github.com/myowinthein/uni-desk/issues/new/choose) for bug reports or feedback. Reports are public; remove credentials, student details, private conversations and confidential source data. Pull-request acceptance and contribution requirements are not documented in this repository.

## License

Uni Desk is licensed under the [MIT License](LICENSE). © 2026 Myo Win Thein.

## Temporary Education Workspaces

Open /workspace to try Student View and the staff console without email registration. Each browser receives an HttpOnly token, with only its SHA-256 hash stored in PostgreSQL. A workspace starts with a fictional education organization and copies the enabled Super Admin source catalog, lasts one hour, and can be extended to a maximum of four hours. End workspace hard-deletes its records and vector namespace. The confirmation also offers the option to open a new workspace.

Apply workspace migrations `001` through `006`, then `009` and `010`, from `db/` in order. Existing databases need only unapplied migrations. The admin migration command applies `007` and `008` separately. Set `WORKSPACE_DATABASE_URL` and `CRON_SECRET` for the daily Vercel cleanup job. Expired access is rejected immediately. Physical deletion runs daily and during new visits. Cleanup retries safely when Vector is unavailable. The previous email sign-in URL redirects to the temporary flow.

The staff dashboard reads workspace activity from PostgreSQL. Migration `010-workspace-dashboard.sql` starts recording the model that answered, Gemini request and token usage, original upload sizes, and extension times. Grant the runtime role `SELECT` and `INSERT` on `workspace_gemini_usage` if it differs from the migration owner. Earlier activity still contributes to counts, with unavailable details shown separately.


New guest sessions and education workspaces start with fictional student names and editable interests. Workspace interests reflect subjects in Discover Uni. Public chat expires after one hour, with extensions up to four hours from start. The platform console lists current demo sessions and shows a short guest ID next to duplicate names. Older public records keep their existing retention and are excluded from the active view.

For a fresh installation, upload [Discover Uni](public/samples/discover-uni.csv) and [U.S. College Scorecard](public/samples/college-scorecard.csv) in Super Admin → Sources.

In Staff View → Sources, assign a file to one institution or include an Institution column for multi-institution data. The default sample contains 36 courses selected and reformatted on 2 December 2026 from the [HESA Discover Uni dataset](https://www.hesa.ac.uk/data-and-analysis/discover-uni-dataset), available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The catalog also includes a 15-college sample from the [2 November 2026 U.S. College Scorecard release](https://collegescorecard.ed.gov/data/) to compare costs and outcomes at U.S. institutions. Student View retrieves and cites rows by institution. Super Admin can pause a source for guest chat and future workspaces. Workspace Staff can add up to five sources, and all sources in the workspace library are available to student chat. Both Sources views use LlamaParse by default for CSV, Excel and PDF uploads when `LLAMA_CLOUD_API_KEY` is configured. CSV and Excel use the built-in importer when LlamaParse is unavailable or the upload exceeds its limits. PDF imports require LlamaParse. In Staff View → Students, add or edit up to three fictional students. Student View lets you switch between them, with separate profiles and conversation lists. The Staff inbox shows the student name on each conversation.

The private staff console opens in Platform mode. Use **View workspace** to inspect an active workspace, then **Assist as staff** to act on it. The session stays scoped to that workspace. The student and staff demos use the same temporary workspace cookie, so opening Staff View requires no second sign-in.

To configure a Gemini key in Settings, set a per-environment `GEMINI_SETTINGS_SECRET` of at least 32 characters. Keep it stable to preserve access to previously saved keys. The environment key remains available when there is no usable saved key. Set `ADMIN_PASSKEY_ORIGIN` to the exact canonical HTTPS origin (or `http://localhost:<port>` for local testing), then enroll a passkey under **Settings → Account & security** after signing in with the admin password.
