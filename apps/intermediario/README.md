# Seresta Intermediario — Cloudflare Worker

The Intermediario Worker uses Cloudflare Workers, D1, WhatsApp Cloud API and
Google Calendar REST. It is separate from the Seresta Local runtime. Staging
remains a controlled pilot, not a production-ready multi-business service.

## Local webhook and D1

From this directory:

```powershell
npm install
```

Create `.dev.vars` locally with synthetic values for offline testing. This file
is ignored by Git:

```text
META_WEBHOOK_VERIFY_TOKEN=local-value
META_APP_SECRET=local-value
```

Then apply only the local migration and start the Worker:

```powershell
npm run db:migrations:local
npm run dev
```

The local Worker accepts a GET subscription challenge and signed POST
notifications at `/webhook`. It stores unique message IDs in the local D1
database, not message content or contact details. POST bodies are capped at
5 MiB. A daily Cron removes deduplication IDs older than eight days, leaving a
one-day buffer beyond Meta's documented seven-day webhook retry period. The
webhook adapter recognizes text messages and counts status events; status data
is not persisted. In controlled staging, allowlisted text messages use either
the legacy single-business pilot or, when `CUSTOMER_LOOKUP_HMAC_SECRET` is
configured, the multi-business engine backed by D1's `business_directory`,
conversation, reservation, and selection stores. The latter remains restricted
to `TEST_SENDER_ID` and does not yet have the durable inbox/outbox and recovery
guarantees planned for Fase 5. A local-only synthetic helper also routes
fixture messages without calling the Worker HTTP handler or external
services. Do not pass `--remote` or use production secrets for local checks.

Webhook unit tests run from the repository root:

```powershell
npx vitest run tests/intermediario
```

### Business-scoped user IDs (BSUID)

As of 18 Dec 2026, the adapter prefers `messages[].from_user_id` or the
matching `contacts[].user_id`, and treats phone fields as optional validated
identifiers. It retains `parent_user_id` and the contact username when supplied.
Outbound messages use Graph API `recipient` for a BSUID and `to` for a phone
number. The staging Graph API version is `v25.0`.
The optional `ENABLE_BSUID_PINGER_ECHO` staging variable defaults to `false`;
when explicitly enabled, only the phone-less `@meta.bsuid.pinger` identity is
answered directly, without invoking booking or Calendar. Provider failures
surface only HTTP status and numeric Meta error codes. Automated tests use a
mocked Graph API; no live pinger message or deployment has been run.

The current Meta [BSUID guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids/)
and [messages webhook reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/)
were checked on 18 Dec 2026. Meta's [OpenAPI repository](https://github.com/meta/openapi)
currently lists WhatsApp API v23.0; because it predates the BSUID `recipient`
changes, the current product docs are authoritative for these fields.

## Controlled webhook staging

`wrangler.webhook-staging.jsonc` defines a separate Worker name and D1 database.
Its entry point is only the webhook callback; it does not expose the synthetic
expiration/outbox routes or the Google OAuth probe. Its separate migration
directory contains the webhook deduplication table, last-business memory,
business directory, and short-lived business-selection tables. The owner-created
staging D1 and original webhook-only Worker were deployed before the live
booking integration.

### Controlled live booking integration

The staging Worker now runs a controlled integration path that
connects the shared conversation coordinator to staging D1, Google Calendar
REST, and WhatsApp Cloud API. It processes only text messages whose
`phone_number_id` and sender match the configured test allowlist. It validates
Meta's webhook signature, persists the webhook message ID and incoming message
before acknowledging, then schedules processing with `ctx.waitUntil()`. This
is a one-sender pilot, not a durable multi-user consumer: `waitUntil()` does
not replace a queue/outbox with leases and recovery.

The optional `CUSTOMER_LOOKUP_HMAC_SECRET` selects the multi-business staging
path for the same allowlisted sender. It resolves `routing_code` against the
unique D1 index for generic link-prefill messages and falls back to the active
directory when message text may name a different local, preserving conflict
checks. The engine passes the resolved business into the shared coordinator,
which scopes conversations and reservations by `business_id`. This path is
code- and mock-tested only; it was not deployed or exercised against live
WhatsApp, Calendar, or D1 resources. It still uses the pilot's single Google
refresh token, so per-owner Calendar isolation remains for Fase 4.

The remote staging D1 migrations `0002`,
`0003_business_directory_and_selection.sql`, and
`0004_live_booking_engine.sql` were applied on 14 Dec 2026. On 15 Dec 2026,
after confirming all nine required secret names and a successful dry-run, the
Worker was deployed with Graph API `v25.0`. Deployment version:
`42473cbf-fb94-4712-aa5d-de8a8d9816eb`. The existing URL remains
`https://seresta-webhook-staging.iqdevtech.workers.dev`; a GET to `/webhook`
without a verification token returned the expected 403.

Manual WhatsApp check (15 Dec 2026): the allowlisted sender received an initial
reply in about 3.9 seconds (one measurement, not a benchmark). The first test
config lacked an active barber. After adding one, OAuth initially returned
HTTP 401 and the general business calendar returned HTTP 404. The owner
refreshed Google credentials and approved switching both calendar IDs to
Cristian's direct calendar, which is already used by Seresta Local. The OAuth
account owns the barber calendars. A safe diagnostic release is active at 100%
as version `748feef2-d2c1-4ed0-9578-990ad48d22cc`; it logs only Google's
bounded OAuth `error` code, never the description or credentials.

Replaying the accumulated `10:30 am` messages and the queue-triggering `hola`
produced duplicate name prompts and welcome menus. The user then started a
clean booking flow and confirmed that the appointment appeared in Google
Calendar. A D1 aggregate query verified one `confirmed` reservation. This
completes the first real WhatsApp-to-Calendar booking path. The user also
manually validated cancellation and confirmed that it worked. Keep the
deployment restricted to the test sender.

Wrangler warned that deploying would replace the Dashboard compatibility date
(`2025-01-01`) with the checked-in date (`2026-12-13`) and add the configured D1
migration metadata. This was expected and the deployment succeeded. Before
applying any future migration, inspect the remote state from this directory:

```powershell
npx wrangler d1 migrations list seresta-webhook-staging --remote --config .\wrangler.webhook-staging.jsonc
```

The following secret names are configured in Cloudflare; never put their
values in chat, the repository, or command history:

```text
TEST_SENDER_ID
WHATSAPP_PHONE_NUMBER_ID
WHATSAPP_ACCESS_TOKEN
SERESTA_TEST_BUSINESS_CONFIG
GOOGLE_OAUTH_CLIENT_ID
GOOGLE_OAUTH_CLIENT_SECRET
GOOGLE_REFRESH_TOKEN
META_WEBHOOK_VERIFY_TOKEN
META_APP_SECRET
```

`CUSTOMER_LOOKUP_HMAC_SECRET` is an optional staging secret, not part of the
existing required-secret list. When configured, it selects the multi-business
path; do not enable it against remote resources until the test directory and
free-tier/no-charge validation plan are confirmed.

`SERESTA_TEST_BUSINESS_CONFIG` must be a dedicated test-business JSON accepted
by `parseBusinessConfig`; do not copy private production configuration. The
configured Graph API version is `v25.0`, matching the version shown in the
Meta app's send-message example and available until 29 July 2028. For a
deliberate redeployment, use only this staging configuration:

```powershell
npx wrangler deploy --config .\wrangler.webhook-staging.jsonc
```

The next step is a single, sequential message from the confirmed allowlisted
test sender. Verify its reply before sending a booking request; check the
calendar event before testing cancellation. Stop if Meta returns an error or
Calendar fails; do not broaden the allowlist or test with other contacts.
Incoming message bodies, replies, and booking data are persisted by the
current D1 adapters without a completed retention policy, so this staging
integration must not receive other people's real data or be treated as
production.

The local D1 business directory stores synthetic business configuration through
an injected config codec. The processor can persist a city choice, explicit
local confirmation, and a ten-minute active-local selection using only the
customer's HMAC lookup key and business IDs; it never stores the message body
or raw sender ID in this selection table. The synthetic flow asks for a city
when names collide, then asks the customer to confirm before routing the next
message to the shared coordinator. The
captured-reply integration test exercises this flow from parsed synthetic
webhook payload through D1-backed selection state; no reply is sent. This
directory/selection path is not wired to the Worker or deployed staging
environment.

Run only the isolated local copy and its dry-run:

```powershell
npm run db:webhook:staging:local
npm run webhook:staging:dev
npm run webhook:staging:dry-run
```

The dedicated D1 and Worker are already deployed. The commands above operate
on the local Wrangler database/runtime or perform a dry-run; they do not
configure the remote Worker. Remote secrets are managed in Cloudflare and must
not be copied into `.env.staging`, the repository, command history, or chat.
The existing Meta callback URL was retained during the approved deployment.

## Google API client compatibility probe

This only bundles and instantiates OAuth2/Calendar clients and generates an
offline authorization URL. It does not open a consent flow, exchange tokens,
refresh credentials, access a real calendar, or prove that the package is
appropriate for production:

```powershell
npm run probe:googleapis
npx wrangler dev --config wrangler.googleapis-probe.jsonc
```

## Google OAuth + Calendar end-to-end probe

The OAuth Worker validates a server-side web-client flow locally: random
one-time `state`, PKCE S256, authorization-code exchange, creation/read/deletion
of a disposable secondary Calendar using only `calendar.app.created`, refresh
token use, then token revocation. Tokens are held only in Worker memory and are
never written to D1, returned, or logged. The temporary PKCE verifier is stored
in local D1 for at most 10 minutes and consumed once.

This is a manual test against Google and creates a real, temporary Calendar
before deleting it. It is not production-ready and must not be deployed. Obtain
the user's explicit authorization before each manual run.

Local-only checks with fake OAuth credentials confirmed the redirect URI,
offline access, requested Calendar scope, PKCE S256, random `state`, and
one-time state consumption/replay rejection. On 11 Nov 2026, an authorized
manual run completed successfully: Google consent, authorization-code exchange,
temporary Calendar create/read/delete, refresh-token validation, and revocation
all succeeded. No token was persisted; D1 had zero remaining OAuth states after
the callback, and the local `.dev.vars` was removed afterward.

Create a Web application OAuth client in Google Cloud with this exact authorized
redirect URI:

```text
http://localhost:8787/oauth/callback
```

In the spike directory, create ignored `.dev.vars` with the client ID and secret
locally (never commit or share the file):

```text
GOOGLE_OAUTH_CLIENT_ID=your-local-client-id
GOOGLE_OAUTH_CLIENT_SECRET=your-local-client-secret
```

Then apply the local-only migration and start the Worker:

```powershell
npm run db:oauth:local
npm run oauth:dev
```

Open `http://localhost:8787/oauth/start` in a browser signed into the test
Google account. On success, the local page reports Calendar create/read/delete,
refresh-token validation/revocation, and that no token was persisted. If cleanup
fails, the response explicitly reports that manual cleanup may be required.
Delete the local `.dev.vars` after the test. Do not use this probe for customer
accounts or real appointments.

## Shared conversation engine in a local Worker

This isolated probe runs the actual `ConversationCoordinator` in Wrangler's
local Workers runtime, with a synthetic business, D1-backed conversation and
reservation repositories, a D1-backed inbox using the shared
`IncomingMessageProcessor`, an in-memory calendar adapter, and a separate
local D1 database. Its outbound transport only captures reply text in memory;
it never sends a message. The probe also writes synthetic run metadata.
Conversation payloads include synthetic message text and WhatsApp identifiers
because the shared coordinator contract needs its context; the inbox clears
those fields after simulated delivery. Never use real contacts or messages
with this probe. Restarting Wrangler between requests verifies that the
conversation state is read back from local D1. This does not prove production
privacy controls, load, or cost.

Run these commands from this directory. Keep the probe local; do not use
`--remote` or deploy this test Worker:

```powershell
npx wrangler d1 migrations apply seresta-local-engine-probe --local --config wrangler.engine-probe.jsonc
npx wrangler dev --local --port 8791 --config wrangler.engine-probe.jsonc
```

In another PowerShell window, send a synthetic booking request and inspect the
coordinator reply:

```powershell
$body = @{ messageId = "probe-001"; message = "Quiero reservar un corte" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8791/probe -ContentType "application/json" -Body $body
```

Stop and restart Wrangler without clearing its local D1 state, then continue
the same synthetic conversation using the same fixed probe contact:

```powershell
$body = @{ messageId = "probe-002"; message = "mañana" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8791/probe -ContentType "application/json" -Body $body
```

The test uses no Meta or Google credentials and sends no WhatsApp messages.
It validates D1-backed queue processing, conversation restoration and the
reservation repository against local SQLite semantics. It does not prove that
the deployed staging Worker is connected, that D1 contention behaves
identically under production load, or that appointments are synchronized with
Google Calendar. The shared inbox contract has no lease owner or fencing token:
`recoverInterrupted()` is only safe in this controlled single-consumer probe.
Do not use it as multi-isolate production recovery until claim leases and stale
worker result protection are designed in the provider-neutral contract.

Local result (9 Dec 2026): after the first synthetic booking request, Wrangler
was stopped and restarted without clearing local D1. The next request retained
the same conversation ID and selected service, advanced from `collecting-date`
to `collecting-time`, and returned availability through the capture-only
transport. The inbox cleared its message content after simulated delivery; the
conversation retains synthetic context. No reservation was created and no
external service was called.

## Conversation expiration: Workflow vs D1 + Cron

This isolated comparison uses synthetic conversation IDs and a local-only D1
database. It does not send WhatsApp messages or connect to Google.

Apply the local migration, then start the Worker with both expiration strategies
available:

```powershell
npm run db:expiration:local
npm run dev:expiration
```

In another terminal, schedule an immediately-due Cron row and invoke the
simulated scheduled event:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/schedule?strategy=cron" -ContentType "application/json" -Body '{"conversationId":"cron-demo","ttlMs":0}'
Invoke-RestMethod -Uri "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*+*+*+*+*"
Invoke-RestMethod -Uri "http://127.0.0.1:8787/state?conversationId=cron-demo"
```

Schedule a short-lived durable Workflow and inspect its row after it wakes:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/schedule?strategy=workflow" -ContentType "application/json" -Body '{"conversationId":"workflow-demo","ttlMs":5000}'
Start-Sleep -Seconds 7
Invoke-RestMethod -Uri "http://127.0.0.1:8787/state?conversationId=workflow-demo"
```

Both approaches use the same generation check. Scheduling a newer expiration
for a conversation increments its generation; an older Workflow instance or
Cron sweep must not close the newer active state. A Cron run can be manually
triggered locally, but production Cron cadence and propagation still affect
when the expiration is processed. This spike tests lifecycle semantics, not
production latency, billing, message delivery, or account-level quotas.

Local result (10 Nov 2026): both strategies closed expired synthetic records;
both left a renewed generation active when an old expiration became due, and
the Workflow closed the renewed record at its new deadline. This validates the
local lifecycle behavior only. It does not measure production timing, cost, or
scale.

The Product Owner clarified that approximately one minute of additional delay
for an inactivity farewell is acceptable, but normal replies must not wait for
expiration processing. D1 + Cron once per minute is the provisional candidate;
platform failures and latency can extend that delay. Validate expiration on
incoming messages independently of Cron, and test recovery, concurrency,
farewell delivery and resource use before adopting it. This proof only changes a
local row; it neither sends messages nor represents a production design.

The Cron sweep uses one D1 batch for three indexed operations: idempotently
enqueue farewells for due generations, close those generations conditionally,
and prune old webhook message IDs. The batch is transactional, so an enqueue
failure cannot close a conversation without recording its farewell. This
avoids per-conversation reads/writes; production load and retention still need
validation.

Local result (11 Nov 2026): 25 simultaneously due synthetic records closed in
one sweep; a renewed generation remained active; and an expiration scheduled
before stopping Wrangler remained in local D1 after restarting the Worker, then
closed when the scheduled handler ran. No external integrations or real user
data were involved.

The local-only `POST /message` route models the inbound-message boundary. It
atomically checks whether the existing generation is still active and
unexpired before renewing it. It returns `context: "continued"` only for an
unexpired context; a message after `expires_at` starts a new generation even if
the Cron sweep has not run yet. The accepted test TTL is capped at ten minutes.
For example:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/message" -ContentType "application/json" -Body '{"conversationId":"synthetic-chat","ttlMs":600000}'
```

This route stores no message body or contact data and does not execute the
conversation engine or send replies. Its state is synthetic and the route is
unauthenticated; do not deploy it or use real conversation IDs.

### Synthetic farewell outbox and webhook-ID retention

The scheduled handler creates at most one outbox row per conversation
generation. The primary key `(conversation_id, generation)` prevents duplicate
farewells when the Cron repeats. It also deletes webhook message IDs older than
eight days; no message body or contact is stored in this deduplication table.
Meta documents webhook retries for up to seven days by default, while the
optional “No Storage” setting shortens that to one hour. The local policy keeps
the agreed eight-day window because the account setting is not yet known:
[Meta webhook retry behavior](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages#webhook-reliability)
and [No Storage](https://developers.facebook.com/documentation/business-messaging/whatsapp/no-storage.md/).

The outbox retry state is modeled, but no provider send is implemented. A
worker must atomically claim a due farewell before attempting delivery. Claims
use a lease and token; only that token can record the result. If a worker
disappears and the lease expires, maintenance marks the result `uncertain`
instead of retrying a send that may already have reached WhatsApp. Use the
local-only routes to schedule and expire a synthetic conversation, claim it,
then record a synthetic result:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/schedule?strategy=cron" -ContentType "application/json" -Body '{"conversationId":"synthetic-chat","ttlMs":0}'
Invoke-RestMethod -Uri "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*+*+*+*+*"
Invoke-RestMethod -Uri "http://127.0.0.1:8787/farewell?conversationId=synthetic-chat&generation=1"
$claim = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/farewell/claim" -ContentType "application/json" -Body '{"conversationId":"synthetic-chat","generation":1,"leaseMs":30000}'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8787/farewell/attempt" -ContentType "application/json" -Body (@{conversationId="synthetic-chat";generation=1;outcome="retryable-failure";errorCode="TEMPORARY";claimToken=$claim.claimToken} | ConvertTo-Json)
```

The agreed policy is three total attempts: the initial attempt, then retries
after 30 seconds and two minutes for retryable failures. A provider acceptance
is recorded as `submitted` (not confirmed delivered); a permanent failure is
terminal. A timeout is recorded as `uncertain` and is not retried automatically
to avoid a possible duplicate. Reconciling uncertain sends through Meta status
webhooks is not implemented. Concurrent workers cannot claim the same pending
row, and concurrent result reports using one claim token can settle it only
once. This route only records simulated outcomes; it never sends a WhatsApp
message.

The webhook unit test now also sends concurrent duplicate deliveries. Against
the local Worker and D1, 20 simultaneous signed deliveries all received HTTP
200 and a local D1 query confirmed exactly one row for that synthetic message
ID.

## Safety and limitations

- The deployed staging Worker does not persist or reconcile WhatsApp status
  notifications.
  - The webhook Worker has a daily local/remote Cron configuration for retention,
    but remote deployment and scheduling have not been tested. The 5 MiB request
    cap is a spike safeguard and should be checked against observed Meta test
    event sizes before production.
- The eight-day retention and retry state machine are local spike policies,
  not a production deployment decision. Terminal outbox-record retention is
  still undefined. Never use the spike with real customer data.
- The outbox models outcomes, but no sender, provider error classification,
  delivery-status reconciliation, or real farewell is implemented.
- The expiration endpoints are unauthenticated test routes and must not be
  deployed or reused in production.
- OAuth requires a separately authorized Google test account and secure,
  local-only credentials. No test credentials belong in this repository.
- Do not deploy the isolated OAuth, engine, expiration, or synthetic routes.
  Only the controlled `wrangler.webhook-staging.jsonc` integration may be
  deployed for the explicitly authorized single-sender pilot. The production
  integration still requires reviewed security, privacy, retention, retry,
  and operational designs. Never use real credentials in automated tests.
