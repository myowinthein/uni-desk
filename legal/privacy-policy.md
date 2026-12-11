# Privacy Notice

Last updated: 2026-12-11

## Who operates this demo

Myo Win Thein operates Uni Desk, a university Q&A demo for trying answers from sample sources and handing a chat over to staff.

For privacy questions or requests, email [mwt.creative@gmail.com](mailto:mwt.creative@gmail.com). Use this private email route rather than posting personal information in public issue reports.

## Intended use and access

The demo is for testers aged 18 or over using fictional or sample information. A workspace opens on request without account registration or age verification. Use official university channels for admissions, student services and enrolment.

Use fictional names, sample questions and public or sample sources. Keep real contact details, student records, identity documents, passwords, financial information and other sensitive or confidential material out of the demo. Content you enter can be stored or sent to providers as described below.

## Information the application handles

| Information | How it is collected and used |
| --- | --- |
| Workspace and profiles | Starting a workspace creates an identifier, a generated email address for internal use, fictional profile details, and session and expiry records. You can edit the workspace name and demo student profiles. |
| Chats | The app stores student messages, AI answers, staff replies, citations, summaries, chat titles, timestamps and model and handoff settings to run the chat and show its history. |
| Sources and imports | The app handles uploaded files or public page URLs and stores extracted source text, filenames, institution labels and import details for previews and answer retrieval. It can also hold a draft during website import. |
| Activity and usage | The app records activity such as uploads, messages and handoffs. It uses counts, model usage and reply timings to show workspace activity, manage provider limits and diagnose failures. An IP address hash is used for rate limiting. |
| Admin access | The app processes administrator usernames and sign-in credentials. It stores password hashes, passkey credential data, and temporary sign-in and assist records. It logs support actions with the administrator, workspace, action and time. |
| Hosting and diagnostics | Vercel receives technical request information such as IP addresses, browser information, paths and times. Runtime and error logs support operations, security and troubleshooting. |

Student and Staff views share the same workspace session. The operator can inspect workspace content and activity and assist through the Super Admin console. If you email the operator, your address and message are used to respond to your request.

## Service providers and AI processing

- **Vercel** hosts the app, processes requests and runs background jobs for chat titles, source indexing and cleanup. See [Vercel’s Privacy Notice](https://vercel.com/legal/privacy-notice) and [runtime-log documentation](https://vercel.com/docs/logs/runtime).
- **Neon PostgreSQL** stores workspace profiles, chats, source copies, activity, temporary session records, and administrator account and passkey records. See the [Neon documentation](https://neon.com/docs/postgres/overview).
- **Upstash Redis** stores the shared source catalog, administrator sessions and assist records, passkey challenges, website import drafts, usage counters and reusable AI replies. It stores any Gemini API key saved by the administrator in encrypted form and carries live updates. **Upstash Vector** receives excerpts from indexed workspace sources and search text derived from questions to find relevant evidence. It also indexes eligible question text to match reusable replies within the same workspace. See [Upstash’s Privacy Policy](https://upstash.com/trust/privacy).
- **Google Gemini API** receives a question, relevant source excerpts and recent chat context when generating an answer. A question may be sent to generate a chat title. Summaries can include text from student, AI and staff messages.
- **LlamaParse**, when enabled, receives CSV, Excel or PDF files to extract their content. Spreadsheet imports can use the built-in parser. The app requests deletion of the temporary provider file and parse job when processing ends.
- **Firecrawl**, when enabled, receives public page URLs and import settings and returns extracted page text. Pages you save become sources in the selected library.

Uni Desk uses the unpaid Gemini tier. Where Google’s unpaid data-use terms apply, Google can use submitted content and generated responses to improve its services, and human reviewers may process them. Google describes regional differences in the [Gemini API Additional Terms](https://aistudio.google.com/docs/terms). Keep chats and imports limited to fictional, public or sample material.

Provider processing can take place outside the country where you access the demo. Following an external link sends a request to that website, whose own privacy practices apply.

## Cookies and browser storage

| Item | Purpose | Duration and controls |
| --- | --- | --- |
| `uni_desk_temporary` cookie | Grants access to the temporary workspace from this browser | The cookie lasts up to four hours. The server controls workspace access separately and clears the cookie when you successfully end your workspace from that browser. |
| Workspace and feedback in session storage | Restores workspace views and recent chat data during a tab session and carries brief feedback between pages | Workspace data is scoped to the browser tab and workspace. You can remove it by clearing site data. |
| `theme` in local storage | Remembers the chosen light or dark appearance | It persists until site storage is cleared. Change the preference with the theme control. |
| `admin_token` cookie | Keeps the administrator signed in | Expires after 24 hours. Successful admin logout clears the cookie and its server-side session record. |
| `uni_desk_passkey` cookie | Links an administrator’s passkey request to its verification challenge | Expires after three minutes. The server challenge can be used once. |

Browser settings can remove or block site storage. Blocking cookies can prevent workspace access or administrator sign-in. Use **End workspace** to request server-side deletion before clearing your browser storage.

## Retention and removal

A workspace starts with one hour of access and can be extended up to four hours in total. Access ends at expiry. The app removes expired workspace records during scheduled cleanup and can also clean them up when new workspaces are created.

Choose **End workspace** to request deletion before expiry. Workspace cleanup checks that any Vector index for uploaded sources is gone before deleting the PostgreSQL records. If the workspace used the answer cache, cleanup also removes its saved replies and checks that the matching entries are gone from Upstash Vector. If cleanup fails, scheduled cleanup can retry expired records. If **End workspace** shows an error, you can try again later.

The shared sample catalog has a separate lifecycle and its listing is public. New workspaces receive copies of eligible catalog sources. Each copy follows its workspace’s retention period. Provider logs and copies follow the applicable service arrangements and retention policies.

## Your choices and requests

You can edit demo profile details in the workspace, stop testing at any time, or request removal by ending the workspace. For access, correction or removal requests, including questions about submissions made through an earlier version of the demo, email [mwt.creative@gmail.com](mailto:mwt.creative@gmail.com). Give enough non-sensitive context to help locate the relevant record.

Requests depend on the operator being able to identify the relevant records. Rights provided by applicable law continue to apply.

## Access limitations

Keep access to your browser session private. Anyone who can use that session can switch between Student and Staff views and see the workspace. Use fictional test conversations in both views.

If someone under 18 has submitted personal information, contact the operator using the private email above so the report and relevant records can be addressed.

## Changes

This notice will be updated when the demo’s described practices change. The date above identifies this version.
