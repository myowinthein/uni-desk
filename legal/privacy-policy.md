# Privacy Notice

Last updated: 2026-12-01

## Who operates this demo

Myo Win Thein operates Uni Desk, an experimental university-information chatbot, to test AI chat, sample-data retrieval, lead-form capture and human-takeover features.

For privacy questions or requests, email [mwt.creative@gmail.com](mailto:mwt.creative@gmail.com). Use this private email route rather than posting personal information in public issue reports.

## Intended use and access

This demo is intended for internal testers aged 18 or over using fictional sample information. It is not a real education, admissions or student-enrolment platform. Test entries are used to evaluate the demo, not to process university applications or conduct admissions follow-up.

Guest access does not require a login or an invitation check. Anyone who knows the deployment link can reach it, and the interface does not verify age. The intended testing audience is therefore not a technical access restriction.

Use fictional names, test contact details and sample questions. Do not enter your own or another person's real contact details, student records, identification documents, passwords, financial information or other sensitive or confidential material. If you enter real information despite this instruction, the application can store and transmit it as described below.

## Information the application handles

| Information | How it is collected and used |
| --- | --- |
| Lead-form entries | The form requests a name, email, telephone number, country, education level, programme of interest and intended intake. Submitted values and a submission time are stored to test lead capture, profile editing and the admin lead view. The guest interface requires the form before chat. |
| Conversations | Guest messages, AI answers, admin replies, timestamps, conversation titles, session identifiers, selected model and conversation mode support chat history, AI responses, summaries and takeover testing. |
| Device information | Browser and operating-system names and versions, device category and timezone are derived in the browser and attached to the initial conversation metadata. |
| Sample sources | Admin uploads are converted into text for retrieval. Source filenames, upload times and source text are stored to support answers and source previews. |
| Admin sessions | Admin sign-in processes the submitted credentials and creates an authentication token linked to the admin username. |
| Hosting and diagnostic data | Vercel receives technical request information, including IP addresses, browser information, requested paths and request times. Runtime and error logs support operation, security and troubleshooting. |

The operator can review conversations, lead entries and device information in the admin panel. The panel also supports downloading lead records as CSV, JSON or Excel for testing. If you email the operator, your address and message are also used to handle that correspondence.

## Service providers and AI processing

The demo uses the following services:

- **Vercel** hosts the application and processes requests and operational logs. See [Vercel's Privacy Notice](https://vercel.com/legal/privacy-notice) and its [runtime-log documentation](https://vercel.com/docs/logs/runtime).
- **Upstash Redis** stores lead entries, conversations, session metadata and admin-session tokens, and carries live-update events. **Upstash Vector** stores source text and receives AI-mode questions for semantic retrieval. See [Upstash's Privacy Policy](https://upstash.com/trust/privacy) and [service terms](https://upstash.com/trust/terms).
- **Google Gemini API** receives questions, recent conversation context and relevant sample-source excerpts to generate answers. When a summary is requested, the stored conversation transcript, including human replies, is sent to Google. Search grounding can also process the question and supplied context through Google Search.

The separate lead-form record is not automatically included in Gemini requests. Personal details typed into a message, however, become part of that message and can be sent to the AI provider.

This deployment uses Gemini's unpaid service. Under [Google's Gemini API terms](https://aistudio.google.com/docs/terms), unpaid-service content and responses can be used to improve Google products and can be reviewed by people, subject to the terms' regional provisions. Google instructs users not to submit sensitive, confidential or personal information to unpaid services. Search grounding has additional processing and retention terms. Do not treat AI messages as confidential communications.

These providers operate internationally, and processing can occur outside the country where you access the demo. Following an external link also sends a request to that website, whose own privacy practices apply.

## Cookies and browser storage

| Item | Purpose | Duration and controls |
| --- | --- | --- |
| `chat:guestId` in local storage | Associates the browser with its submitted lead and conversations | No automatic expiry is set by the application. It remains until site storage is cleared or the browser removes it. |
| `theme` in local storage | Remembers the chosen light or dark appearance | No automatic expiry is set. It can be changed through the theme control or removed with site storage. |
| `admin_token` cookie | Keeps an administrator signed in | Expires after 24 hours; admin logout clears the cookie and its server-side token record. It is not a guest account cookie. |

The demo has no cookie-preference panel. Browser settings can remove or block site storage, but this can prevent conversation restoration or admin sign-in. Clearing browser storage removes the local identifier; it does not delete records already held by the application or its providers.

## Retention and removal

School Workspace opens without email registration. It stores a fictional school profile, uploaded test sources, and conversations in PostgreSQL. Matching source rows may be sent to Upstash Vector and Gemini. An HttpOnly browser cookie grants access for one hour, extendable up to four hours. Access ends at expiry. Expired workspace records and vectors are hard-deleted during daily cleanup and when encountered during new visits. If the vector service is unavailable, deletion is retried. End workspace requests immediate deletion of the current workspace. You can choose to open a new workspace afterward.

Public guest-chat lead entries, conversations and uploaded source records have no automatic expiry. They remain stored until the operator removes them. Ending a public guest chat does not delete its contents.

Admin controls can clear leads, clear conversations and their principal metadata, or remove uploaded sources and their vectors. These controls do not automatically remove downloaded exports, provider logs or provider-held copies. Some technical records, such as the selected model associated with a session, remain after the current bulk conversation-clear operation.

Provider logging and retention are governed by the relevant service arrangements and provider policies. Clearing application records does not mean every provider copy or log is immediately erased.

## Your choices and requests

You can stop testing at any time and edit submitted lead-form values through the Profile page. To ask about information connected to your test, or request access, correction or removal, email [mwt.creative@gmail.com](mailto:mwt.creative@gmail.com). Give enough non-sensitive context to help locate the relevant record; do not send passwords or identity documents.

The application has no guest self-service deletion control. Requests require the operator's attention and the ability to identify the relevant records. This notice does not restrict any rights provided by applicable law.

## Access limitations

Guest records are associated with browser-generated identifiers rather than authenticated guest accounts. Guest endpoints rely on knowledge of those identifiers; possession of a guest or conversation identifier can expose the associated records. Do not share identifiers or use the demo as a private communications channel.

If someone under 18 has submitted personal information, contact the operator using the private email above so the report and relevant records can be addressed.

## Changes

This notice will be updated when the demo's described practices change. The date above identifies this version.
