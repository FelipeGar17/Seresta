---
name: meta-whatsapp-business
description: 'Use when working with Meta Graph API, WhatsApp Business Cloud API, Meta OpenAPI, WhatsApp Flows or appointment booking, webhooks, templates, Embedded Signup, Meta MCP servers, phone-number onboarding, API permissions, or integration troubleshooting.'
---

# Meta WhatsApp Business

Use this skill for Seresta Intermediario and future WhatsApp Business product
work. Do not change or audit Seresta Local/Electron unless the user explicitly
asks.

## Product boundaries

- **Intermediario:** Seresta owns and operates one WhatsApp Business number;
  customers identify the salon within Seresta's conversation. Do not ask a
  salon owner to connect their own business number or provide tenant setup
  information in this product.
- **Per-business WhatsApp product:** each business connects its own number.
  Treat this as a separate future onboarding flow, likely using Meta Embedded
  Signup. Keep it out of Intermediario implementation until approved.
- **Shared booking behavior:** where product requirements permit, map text and
  Flow submissions into the same provider-neutral conversation and reservation
  contracts. Keep Meta payloads, tokens, Flows encryption, and webhook details
  in adapters, not in the booking/NLP core.

## Source-of-truth workflow

1. Check current Meta developer documentation before implementation; note the
   access date, Graph API version, Flow JSON/data API versions, permissions,
   account prerequisites, and rollout/beta warnings.
2. Use the official [Meta OpenAPI repository](https://github.com/meta/openapi)
   to inspect operations and schemas. The repository may not track the newest
   Graph API version; compare its spec with current Meta docs and the version
   enabled for the app. Do not generate or adopt a full SDK without measuring
   bundle, runtime, and maintenance cost.
3. Use official Meta docs and examples for WhatsApp Flows, Cloud API, webhooks,
   templates, and Embedded Signup. Examples are references, not production
   implementations; adapt them to Seresta contracts, persistence, error
   handling, and privacy rules.
4. Distinguish:
   - OpenAPI: a machine-readable API contract.
   - Meta MCP: remote tools an AI agent invokes using a person's Meta
     permissions; it is not Seresta's runtime API or an embedded customer
     onboarding SDK.
   - Embedded Signup: the customer-facing authorization/onboarding flow for
     connecting a business's WhatsApp assets to a partner app.
5. Before any real Meta API call, account change, phone registration, message
   send, webhook modification, or token creation, obtain explicit user
   authorization. Prefer test assets and read-only checks. Never expose or log
   access tokens, private keys, customer content, or decrypted Flow payloads.

## WhatsApp Flows workflow

For any Flow feature, follow [the appointment Flow research guide](./references/flows-for-appointments.md).

1. Confirm the use case, product (Intermediario vs future per-business
   connection), whether the Flow is started by a user or business, and what
   data is actually required.
2. Decide whether static Flow JSON and local navigation are enough. Add a
   data-exchange endpoint only for data that must be dynamic (for example,
   current availability); extra endpoint round trips add latency and
   operational work.
3. For appointment booking, keep the service catalog, timezone/date rules,
   availability checks, conflict checks, and reservation creation in the
   existing shared booking domain. A Flow selection is input, not proof that a
   slot remains available. Recheck availability and commit idempotently at
   submission.
4. Follow the current Flow API, Flow JSON, component, data-exchange, encryption,
   health-monitoring, and message/template requirements. Treat protocol
   versions and API versions as separate and verify both.
5. Design for privacy and failure: collect the minimum data, validate every
   field server-side, protect tenant/session binding, use HTTPS and Meta's
   required encrypted data exchange, return valid protocol responses, and
   provide a clear text-based fallback when the Flow cannot be opened or
   completed.
6. Test with synthetic bookings and Meta test assets first. Measure completion
   rate, endpoint latency, failure rate, and API/resource usage before claiming
   a Flow is cheaper or faster than the conversational path.

## Meta MCP safeguards

- Verify the exact MCP server, supported client list, beta status, OAuth scopes,
  and tool effects in Meta's current documentation.
- Prefer read-only permissions. MCP tools can act with the connected user's
  granted permissions; require user approval for writes, phone-number
  registration, sending messages, webhook changes, and token-related actions.
- Do not connect production accounts to experimental agents or process
  untrusted webhook/customer content with write-capable tools.

## Expected outcome

For implementation tasks, provide a small, tested adapter change with no
duplicated reservation logic. For research tasks, summarize the current
officially supported path, version/permission prerequisites, costs and risks,
and decisions that still require the user's approval. Do not turn a research
recommendation into a product or policy decision without confirmation.
