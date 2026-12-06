# WhatsApp Flows for Seresta appointments

Initial research date: 2026-11-12. Recheck Meta documentation before
implementation because Graph API, Flow JSON, data API versions, components, and
account models can change.

## What a Flow adds

A WhatsApp Flow is a multi-screen interactive experience that opens inside
WhatsApp. Meta's official appointment example collects booking information in
the Flow and delivers the completed response to a webhook. The Flow can make
service/date/time selection more structured than several free-text turns, but
it does not replace Seresta's booking rules or guarantee availability.

## Static vs. dynamic data

- Use Flow JSON and local screen navigation for stable choices and input that
  do not need a server round trip.
- Use a Flow data-exchange endpoint when a screen needs live data or dynamic
  navigation. For Seresta this may be needed to retrieve valid times for a
  selected service/date and to revalidate a selected slot at final submission.
- Meta recommends avoiding endpoint calls when they are not needed because
  they add latency and complexity. Keep the dynamic path short.

## Candidate appointment journey

1. Start the Flow from an appropriate WhatsApp interactive message or approved
   template, according to the current messaging-window and template rules.
2. Collect only required information, such as service, date, and an available
   time. Use only component types supported by the current Flow JSON version.
3. For live availability, call the Flow endpoint and delegate date, timezone,
   opening hours, service duration, and conflict rules to the existing
   provider-neutral booking domain.
4. On submit, recheck the selected slot against Calendar/local reservations and
   create the reservation through the same idempotent application service used
   by the text conversation. Never trust a previously displayed slot as still
   free.
5. Process the Flow completion webhook through the normal inbound-message
   pipeline, preserving message/event deduplication and the tenant or
   intermediary routing decision. Return a clear success or recoverable error
   state to the user.

## Endpoint security and reliability

Meta's current endpoint guide requires HTTPS and encrypted data exchange. The
encryption guide specifies a 2048-bit RSA key pair and encrypted request/response
payloads. Keep private keys server-side, never log plaintext payloads, validate
the decrypted schema, and bind each Flow session to an unpredictable
`flow_token` and the correct business/conversation.

For a future per-business product, Meta warns that Solution Partners managing
multiple businesses should use a dedicated endpoint and encryption key pair per
Messaging account. Keep this tenant boundary explicit; do not use a global
business context or reuse keys across customers.

Flow endpoints must meet Meta's reliability and performance requirements and
handle data-exchange, error-notification, and health-check requests. Consult
current protocol/version documentation rather than copying old sample code.
Do not implement encryption from scratch without using a maintained,
reviewed library and tests against Meta's official examples.

## API lifecycle and versions

Meta's Flows API is part of Graph API and supports creating draft Flows,
uploading Flow JSON, publishing, and associating an endpoint. The appointment
category is available in the current Flow API reference. Verify current
Graph API and Flow JSON/data API versions before creating or publishing.

The Meta OpenAPI repository is useful for generated request/response types and
contract checks, but its WhatsApp spec version may lag current Graph API
examples. Cross-check every endpoint and field against the live documentation.
Do not bundle the full specification or a large generated SDK into the runtime
without a measured need.

## Product placement

- **Intermediario:** a Flow could be a structured booking UI opened from
  Seresta's shared number. It should still resolve the salon and use the same
  booking engine; it does not connect the salon's own number.
- **Future per-business product:** Embedded Signup handles the business
  owner's Meta authorization and asset connection. A Flow is for the end
  customer's interaction after onboarding, not a substitute for Embedded
  Signup or Meta app review.

## Official references

- [WhatsApp Flows overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/)
- [Flows API](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/flowsapi)
- [Flow JSON](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/flowjson)
- [Flow components](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/components)
- [Implement Flow endpoints](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/implementingyourflowendpoint)
- [Flows encryption](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/whatsapp-business-encryption)
- [Flows health monitoring](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/healthmonitoring)
- [Appointment-booking tutorial](https://developers.facebook.com/blog/post/2024/02/27/appointments-with-whatsapp-flows/)
- [Meta WhatsApp Flows endpoint examples](https://github.com/WhatsApp/WhatsApp-Flows-Tools/tree/main/examples/endpoint/nodejs/book-appointment)
- [Meta OpenAPI specifications](https://github.com/meta/openapi)
- [WhatsApp Business Tools MCP](https://developers.facebook.com/documentation/mcp/whatsapp-business-tools-mcp)
