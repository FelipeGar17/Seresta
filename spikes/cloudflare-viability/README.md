# Cloudflare viability spike

Isolated proof of Worker request verification, D1 idempotency, and a minimal
`googleapis` compatibility probe. It does not import into the Seresta Local
runtime and is not production-ready.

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
webhook adapter recognizes text messages in memory and counts status events,
but the deployed Worker does not pass messages to the booking core or persist
status data. A local-only synthetic helper parses fixture webhook payloads,
derives an HMAC customer key, routes through the intermediary processor backed
by local D1 directory/selection stores, and captures reply text in memory. It
does not call the Worker HTTP handler, perform webhook signature validation or
message-ID deduplication, send replies, or use real contacts/services. Do not
pass `--remote` or use production secrets for local checks.

Webhook unit tests run from the repository root:

```powershell
npx vitest run tests/cloudflare-spike
```

## Isolated webhook staging

`wrangler.webhook-staging.jsonc` defines a separate Worker name and D1 database.
Its entry point is only the webhook callback; it does not expose the synthetic
expiration/outbox routes or the Google OAuth probe. Its separate migration
directory contains the webhook deduplication table, last-business memory,
business directory, and short-lived business-selection tables. The directory
and selection migration has been applied only to local D1; the remote staging
D1 still has only `webhook_messages`. The owner-created staging D1 and Worker
have been deployed; the deployment does not include business routing, booking,
outbound messaging, or status reconciliation.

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

The dedicated D1 was created by the account owner and its ID is configured
here. Before deploying, prepare `.env.staging` locally with
`META_WEBHOOK_VERIFY_TOKEN` and `META_APP_SECRET`; this file is git-ignored.
Never put real values in the repository, command history, or chat. After
explicit approval, apply the remote migration and deploy with
`--secrets-file .env.staging`. Configure Meta only after deployment returns the
HTTPS callback URL.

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
local Workers runtime, with a synthetic business, in-memory conversation and
calendar adapters, and a separate local D1 database. D1 stores only probe
metadata (message ID, business ID, conversation ID, timestamp); it does not
store message text or the conversation. This verifies Worker compatibility
and D1 access together, but does not prove durable conversation persistence,
production load, or cost.

Run these commands from this directory. Keep the probe local; do not use
`--remote` or deploy this test Worker:

```powershell
npx wrangler d1 migrations apply seresta-local-engine-probe --local --config wrangler.engine-probe.jsonc
npx wrangler dev --local --port 8791 --config wrangler.engine-probe.jsonc
```

In another PowerShell window, send synthetic input and confirm the response
includes the real engine reply and an incremented D1 row count:

```powershell
$body = @{ messageId = "probe-001"; message = "Quiero consultar servicios" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8791/probe -ContentType "application/json" -Body $body
```

The test uses no Meta or Google credentials and sends no WhatsApp messages.
Because conversation state is in memory, restarting the Worker may lose it;
a D1-backed `ConversationStore` and durable reservation repository remain
unproven and must be designed and tested before any production hosting decision.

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

- The test Worker acknowledges webhook messages after D1 ID persistence; it
  recognizes text payloads in memory but does not run the conversation engine
  or send replies. Status notifications are counted, not persisted or
  reconciled.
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
- Never deploy this spike remotely or use the provided Meta test token in
  automated tests. The production integration requires a reviewed security,
  privacy, retention, retry, and operational design.
