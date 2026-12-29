# DimePay integration handbook for Package Boss

## Purpose and scope

This guide records the sandbox integration approach, setup instructions, implementation decisions, known limitations and launch checks for future Package Boss developers. It covers DimePay API v2 and the locally tested Web SDK 2.x flow. Confirm provider documentation and account capabilities before each production release.

**Status as of 23 December 2026** — The sandbox integration has been exercised. Production readiness remains unverified. The local demo and scripts are test harnesses and require application authentication, durable storage and operational controls before deployment.

## Quick decision guide

| Approach | Best fit | Main trade-off |
|---|---|---|
| Embedded Web SDK checkout | Customers pay for a delivery inside the app | Requires widget integration, callback handling and backend reconciliation |
| Hosted checkout | Fast initial integration or a fallback payment page | Customer leaves the app for the payment page |
| Card tokenization and saved-card charge | Customers explicitly opt in to future delivery payments | Requires consent, ownership controls and handling verification or additional authentication |
| Authorization then capture | Final delivery price is known after an initial hold | Holds expire and capture can fail; confirm rules with DimePay |

Start with a single delivery payment and a reliable payment ledger. Add saved cards only after ownership, consent, removal and recovery are designed. Confirm whether off-session charges are enabled for the account and which card-network rules apply.

## Environments and credentials

| Environment | Address | Use |
|---|---|---|
| API reference mock | https://docs.dimepay.net/_mock/apis/v2/dime-v2 | Documentation exploration |
| Sandbox | https://sandbox.api.dimepay.app/dapi/v2 | Test records and simulated payments |
| Production | https://api.dimepay.app/dapi/v2 | Live payment processing |

Sandbox and production use separate credentials and data. Check the configured host and key pair together. A key prefix alone does not establish the environment. Never switch the existing test harness to production to troubleshoot a sandbox failure.

Every authenticated v2 request uses both headers.

~~~http
X-Dime-Client: <client key beginning ck_>
Authorization: Bearer <secret key beginning sk_>
Content-Type: application/json
~~~

Store the secret in a backend secret manager in deployed environments. For local development, keep the following values in the ignored parent `.env` file or process environment.

~~~dotenv
DIME_CLIENT_KEY=ck_REPLACE_WITH_SANDBOX_CLIENT_KEY
DIME_SECRET_KEY=sk_REPLACE_WITH_SANDBOX_SECRET_KEY
~~~

The existing scripts prefer process environment variables over the file. Do not print the file, commit it, put secrets in browser code or include them in support tickets. Rotate exposed credentials and update dependent services. Keep separate credentials and access controls for each environment.

## Existing local workspace

The test project is under `C:\Users\grush\Downloads\Master\Devop\Dimepay_test\`.

| Location | Purpose |
|---|---|
| `Test-DimePay.ps1` | Read-only authentication and invoice connectivity check |
| `Invoke-DimePaySuite.ps1` | Read-only list, authentication and pagination checks |
| `Test-DimePayWebhook.ps1` | Offline signature checks with synthetic data |
| `sdk-demo\` | Local embedded card and checkout demonstration |
| `webhook\` | Signed webhook receiver, ngrok tunnel and test logs |
| `batch-tests\` | Sandbox payment lifecycle tests, recovery scripts and report |
| `reports\` | Read-only suite reports |
| `test-settings.json` | Test settings, including the configured test email |

These files may contain sensitive identifiers and local test state. Keep `.env`, `.webhook-secret`, `.demo-state.json`, `.batch-state.json` and webhook registration data private. Check ignore rules before committing. Do not publish logs or reports without reviewing their contents.

### First connection

Open PowerShell in the test directory.

~~~powershell
Set-Location 'C:\Users\grush\Downloads\Master\Devop\Dimepay_test'
.\Test-DimePay.ps1 -SelfTest
.\Test-DimePay.ps1
.\Invoke-DimePaySuite.ps1
.\Test-DimePayWebhook.ps1
~~~

The self-test and webhook test work offline. The connectivity check and suite require sandbox access. Empty lists are valid. Review exit codes and reports. The suite uses GET requests and does not create payments.

A minimal read-only request from a backend shell can use environment variables already loaded into the process. Do not paste actual values into shell history.

~~~powershell
$headers = @{
  'X-Dime-Client' = $env:DIME_CLIENT_KEY
  Authorization = "Bearer $env:DIME_SECRET_KEY"
  Accept = 'application/json'
}
Invoke-RestMethod -Method Get -Uri 'https://sandbox.api.dimepay.app/dapi/v2/invoices?limit=1' -Headers $headers -MaximumRedirection 0
~~~

This command may display invoice data. Use the included script when a sanitized result is preferable. Clear the shell variables after use and avoid transcript logging of credentials.

## API conventions

Use v2 plain JSON for direct REST requests. The v1 JWT envelope and authentication headers differ. The SDK checkout may separately require a backend-signed payload. Follow the SDK version's documentation for that flow.

Treat provider tokens as opaque strings. Store them in fields with sufficient capacity, up to 64 characters per the v2 guide. Never infer identity or object type from a token's length. Distinguish the provider token from your own order or reference ID.

Amounts are in major currency units. For example, 1,000 JMD is sent as `1000`. Send at most two decimal places. Store money internally using integer minor units or decimal arithmetic, and convert at the API boundary. Validate currency and rounding explicitly.

The API does not validate that the order or payment total equals subtotal plus tax and shipping minus discounts. Calculate and validate the amount on the server. Invoice tax is a percentage and DimePay calculates the invoice total. The v2 guide specifies a minimum of 200 JMD or 1 USD for orders and hosted pages. Check the current endpoint schema for other currencies and operations.

List endpoints use cursors and `has_more`. Pass the last token as `starting_after` when walking forward. Handle empty lists, page limits and repeated cursors defensively.

## Integration architecture

Keep the browser, application backend, database and DimePay responsibilities separate.

1. The authenticated customer requests a delivery quote.
2. The backend validates the delivery details, computes the price and creates an internal payment attempt with a stable reference.
3. The backend creates the checkout or charges an authorized saved-card token.
4. The browser displays a pending or completed result based on backend state.
5. The backend verifies provider responses and signed webhooks, then reconciles the amount, currency and reference.
6. A durable state transition schedules delivery dispatch exactly once after the required payment condition is met.

Keep payment state separate from delivery state. A payment can succeed while dispatch fails. Persist a dispatch job or outbox entry in the same database transaction that marks a delivery paid. Make the dispatch consumer idempotent as well.

Suggested internal records include customer ID, delivery ID, attempt ID, provider order and transaction tokens, amount in minor units, currency, status, timestamps and a sanitized error code. Maintain an append-only payment history. Store card tokens encrypted with access controls and associate them with the authenticated owner. Store only permitted display metadata such as brand and last four digits.

### Suggested state transitions

| Internal state | Meaning | Allowed next action |
|---|---|---|
| CREATED | Quote and attempt stored | Start checkout |
| PENDING | Awaiting provider confirmation | Poll or await signed event |
| AUTHORIZED | Hold confirmed | Capture or void according to policy |
| PAID | Captured payment verified | Enqueue dispatch once |
| FAILED | Definitive payment failure | Offer a new attempt |
| UNKNOWN | Network result uncertain | Reconcile before retrying |
| PARTIALLY_REFUNDED | Some funds returned | Track remaining refundable amount |
| REFUNDED | Full amount returned | Close refund workflow |

Map provider statuses explicitly and keep unknown statuses pending for investigation. An authorization alone should not trigger dispatch unless the business has deliberately accepted that risk.

## Checkout options

### Embedded Web SDK

The local demo pins `@dimepay/web-sdk` 2.0.3. Its installed README describes `initPayment` and `initCard`. Review the current package documentation and release notes before upgrading. The demo serves its widget locally on port 8790.

~~~powershell
Set-Location 'C:\Users\grush\Downloads\Master\Devop\Dimepay_test\sdk-demo'
npm install --ignore-scripts
node server.cjs
~~~

Open http://127.0.0.1:8790/ . The demo has separate actions for card entry, sandbox verification, saved-card charging and checkout. It persists test state to prevent accidental repeat charges. If the port is occupied, inspect the existing demo process before starting another.

The backend prepares an order reference and signs the checkout payload. The browser receives the client key, order reference and signed payload. The demo uses `initPayment` with `mountId`, `client_id`, `order_id`, `data`, `total`, `currency`, `test` and `origin`. Use the local `app.js` and `server.cjs` as examples of the tested wiring.

Handle `onReady`, `onSuccess`, `onFailed`, `onError` and `onCancel`. Treat callbacks as user-interface signals. A success callback must not alone mark a delivery paid. Look up the order or transaction on the backend and validate it against the stored attempt.

For production, replace the demo's single global state file with per-customer database records. Add authenticated routes, CSRF protection where applicable, rate limits, server-side price calculation and a durable attempt journal. Do not accept browser-supplied amounts, customer ownership claims or arbitrary signed payloads.

### Hosted checkout

The v2 reference documents `POST /payments/hosted-page` and `POST /orders`. Use the returned order token to construct the documented hosted payment URL when appropriate. Follow the response schema carefully because a configured checkout URL may refer to your own cart.

Send the customer to the sandbox payment page during testing. Configure a trusted return URL and show a pending status on return until the backend verifies payment. A browser redirect is not proof of payment. Test cancellation, back navigation, expired sessions and abandoned checkout.

Hosted checkout can reduce custom card-entry work. It still requires payment tracking and server-side verification.

## Saved cards and repeat delivery payments

1. Explain the intended future use and obtain explicit consent before saving a card.
2. Create a tokenization request with `POST /card-tokenization` using a unique internal ID, currency and required `webhookUrl`.
3. Present the hosted `card_url` or use the SDK's secure card form.
4. Complete verification using `PUT /card-tokenization/verify` when the request is in `VERIFICATION`.
5. Retrieve the stored card with `GET /cards/{card_request_token}`. Save the returned card token against the authenticated customer.
6. For a later delivery, validate ownership and consent, calculate the price on the server and submit `POST /payments/sale` with the card token.
7. Confirm the transaction and reconcile the delivery before dispatching.

The provider documents a small real verification charge in production that is not refunded. Explain this to the customer before verification. The sandbox documents value 65 for verification and also accepts 1.58, 28 or 32.46. Never hard-code a sandbox verification value in a production flow. The customer must supply the actual statement amount for production verification.

The sandbox demo's automatic verification is a test convenience. Production customers may need time to read their statement. Show a clear pending state and handle incorrect values and expiration. The v2 reference states that three incorrect attempts close the request.

Never store full card numbers or CVV/CVC values. PCI SSC prohibits retaining card verification codes after authorization, including when a customer consents. Use provider-controlled card entry and follow the applicable PCI DSS assessment process.

### Consent and removal

Record the customer, consent timestamp, terms version, permitted use and any limits. Show the amount and currency before the customer selects Request delivery. Obtain the appropriate authorization for each charge according to the agreed terms and provider requirements.

Allow customers to remove saved cards and withdraw future-use consent. Immediately disable local use when consent is withdrawn. Request provider deletion where supported and track any unresolved provider-side deletion. Consider active subscriptions and billing dependencies before deletion.

The sandbox deletion test returned HTTP 400 for both disposable cards, with DimePay reporting that each was a merchant billing payment method. The cards remain stored. This limitation needs provider clarification or a suitable test account before deletion can be considered verified. Existing cards were preserved.

## Example request shapes

These examples illustrate backend requests. Replace placeholders with values from a verified internal attempt. Do not accept a card token, amount or reference from an untrusted browser without checking ownership and server-side records.

A saved-card sale uses the card token returned by the card lookup.

~~~json
{
  "token": "<stored card token>",
  "id": "<unique internal attempt reference>",
  "currency": "JMD",
  "subtotal": 1000,
  "total": 1000,
  "tax": 0,
  "email": "sandbox-customer@example.com",
  "ipAddress": "198.51.100.10",
  "referenceTransactionId": "PB-DELIVERY-EXAMPLE"
}
~~~

Submit this shape to `POST /payments/sale` with the authenticated v2 headers. The IP address and email above are synthetic examples. Apply the current schema and your privacy policy to real requests.

For capture, void and refund, the tested request shape identifies the original transaction.

~~~json
{
  "transaction_id": "<original transaction token>"
}
~~~

Use `PUT /payments/capture` or `PUT /payments/void` for the relevant authorization. Use `PUT /payments/refund` for a captured sale. A partial refund adds an amount.

~~~json
{
  "transaction_id": "<original transaction token>",
  "amount": 400
}
~~~

Check the response and retrieve the original record before updating the internal ledger. Do not use the same operation for multiple deliveries. For uncertain outcomes, reconcile before sending any further mutation.

## Backend implementation checklist

### Suggested application routes

These are proposed Package Boss routes. They are not DimePay endpoints.

| Route | Responsibility |
|---|---|
| `POST /deliveries/{id}/payment-attempts` | Authenticate the customer, validate the quote, lock the delivery and create or return an attempt |
| `GET /payment-attempts/{id}` | Return the authorized customer's current payment state |
| `POST /cards/setup` | Record consent and create a provider tokenization request |
| `GET /cards` | Return only the current customer's permitted display metadata |
| `DELETE /cards/{id}` | Disable future local use and request provider deletion when supported |
| `POST /webhooks/dimepay` | Verify the raw signed body and durably enqueue the event |
| `POST /staff/payments/{id}/refunds` | Authorize staff, validate the remaining balance and record a refund attempt |

Use an opaque internal card ID in the browser. Look up the provider token on the server after checking the authenticated customer. Never allow a browser to select another customer's token. Protect state-changing routes with the application's normal authentication and CSRF controls.

### Payment and dispatch invariants

- A delivery can have only one active payment attempt at a time.
- A captured amount and currency must match the approved quote before the delivery is marked paid.
- A paid delivery has one dispatch instruction, even when the same webhook is delivered repeatedly.
- Refund totals cannot exceed the captured amount. Store pending refund reservations to prevent concurrent refunds exceeding the balance.
- An UNKNOWN attempt blocks a new charge until reconciliation or an authorized manual resolution.
- A failed dispatch is retried independently from payment.

Use database uniqueness constraints and transactions to enforce these rules across multiple application instances. An in-memory lock or disabled button is useful for the interface and provides no cross-instance guarantee.

### Webhook processing sequence

1. Read the raw body with a strict size limit.
2. Verify the signature against the endpoint secret in constant time.
3. Parse and validate the event, merchant and resource identity.
4. Insert the event into a durable inbox with a unique event ID.
5. Return 2xx after durable acceptance. Return an error if persistence fails so the provider can retry.
6. Process the inbox asynchronously. Retrieve current provider state when needed.
7. Update the payment ledger and dispatch outbox transactionally.
8. Retry failed workers and alert on events that remain unprocessed.

Track duplicate receipt counts without storing raw sensitive payloads in ordinary logs. Protect any retained payloads with access controls and a retention policy.


## Payment operations

| Operation | Endpoint | Check |
|---|---|---|
| Sale | `POST /payments/sale` | Successful response status and transaction token |
| Authorize | `POST /payments/auth` | Authorization status and expiry rules |
| Capture | `PUT /payments/capture` | Capture result and original transaction state |
| Void | `PUT /payments/void` | Authorization voided before capture where allowed |
| Refund | `PUT /payments/refund` | Original transaction and refunded amount |
| Retrieve | `GET /transactions/{token}` | Amount, currency, status and reference |

The tested refund body uses `transaction_id` containing the original transaction token. Include `amount` for a partial refund. Omitting it refunds the remaining amount according to the v2 guide. Check current schemas for required fields and eligibility.

For example, the sandbox test refunded JMD 400 from a JMD 1,000 sale and then refunded the remaining JMD 600. The original transaction was marked refunded. Track each refund separately and prevent cumulative refunds from exceeding the captured amount. Require staff authorization and an audit reason for refund actions.

### Retry and duplicate protection

DimePay documents that sales, authorizations, refunds, orders and hosted-page creation are not generally idempotent. Repeating a timed-out request can create another financial operation. An internal reference is useful for reconciliation but is not a provider deduplication guarantee.

Create a durable attempt record before sending the request. Use a database uniqueness constraint and transactional lock to prevent concurrent attempts for the same delivery. Keep the same business reference for an unresolved attempt. After a timeout or ambiguous 5xx response, mark it UNKNOWN and look up the order or transaction using the supported filters. Escalate if the result cannot be established. Retry only after confirming the prior operation did not succeed.

The v2 retry guide documents specific idempotency support for subscription resume and Bridge transfers, with separate behavior for Dime billing. Do not assume that support applies to sales or refunds. Check the endpoint documentation before sending an `Idempotency-Key`.

### Error handling

| Response | Typical action |
|---|---|
| 2xx | Validate the response body and business status |
| 400 | Inspect the error code and parameter, then correct the request |
| 401 / 403 | Check key pair, environment and permissions |
| 402 | Handle a card decline and leave the delivery unpaid |
| 404 | Check the resource token and environment |
| 429 | Respect rate limiting and back off |
| 5xx / timeout | Treat payment outcome as uncertain and reconcile before resubmission |

Do not show raw provider errors or secrets to customers. Use a clear message and an internal correlation ID. Keep logs limited to sanitized metadata. A failed network response does not establish that the payment failed.

## Webhooks

Register an HTTPS endpoint with `POST /webhook-endpoints`. Choose relevant event types using `GET /webhook-event-types`. Keep the returned signing secret on the backend. The registered webhook endpoint and per-request `webhookUrl` serve documented purposes that can vary by flow. Verify the actual events received for each integration path.

For v2, verify `X-Dime-Signature` against the exact raw request bytes using HMAC-SHA256 and the endpoint signing secret. Compare in constant time. Reject missing or invalid signatures before parsing or processing the event. Enforce request size limits and validate the event schema and expected merchant.

Persist accepted events durably with a unique `event_id`. Acknowledge quickly after durable acceptance, then process asynchronously. Repeated events must not repeat payment state changes or dispatch. Unknown event types should be handled safely. Events may arrive out of order, so retrieve current provider state when necessary and avoid regressing a completed payment.

The v2 guide requests a 2xx response within seven seconds. Failed deliveries are retried over roughly three days, up to nine attempts. The guide describes `Retry-After` behavior for 429 and 503 responses. Inspect `GET /webhook-events/{token}` for attempts and use `POST /webhook-events/{token}/replay` for recovery. Replay may deliver the same event ID again. Check endpoint subscriptions before replaying because other subscribed endpoints can receive it.

Rotate signing secrets using the documented endpoint operation. Coordinate rotation with receiver deployment and test incoming events afterward. Monitor failures and pending deliveries. Use a periodic reconciliation job to recover missed events.

### Local tunnel

The local receiver binds to 127.0.0.1:8787. ngrok forwards a public HTTPS URL to it. The sandbox registration is recorded in `webhook\webhook-endpoint.json` and the signing secret in `webhook\.webhook-secret`. Keep both private.

~~~powershell
Set-Location 'C:\Users\grush\Downloads\Master\Devop\Dimepay_test\webhook'
node test-tunnel.cjs
.\Stop-Webhook.ps1
~~~

The tunnel probe tests synthetic requests. A real sandbox event and provider delivery history are needed to verify DimePay delivery. Restarting ngrok may change the URL. Update the existing registration and signing configuration as required. Stopping ngrok does not remove the provider registration. Disable or update the registration when the tunnel is unavailable.

Use a stable HTTPS endpoint and a managed queue in production. Do not expose the local demo server through the tunnel.

## Results from the recorded sandbox run

| Check | Outcome | Scope |
|---|---|---|
| Invalid card token | Passed | Sandbox rejected with HTTP 400 |
| Duplicate-charge prevention | Passed | Two simultaneous local calls produced one sandbox transaction |
| Decline handling | Passed | Local simulated HTTP 402 only |
| Timeout recovery | Passed | Local simulation with real read-only lookup |
| Authorize and capture | Passed | Sandbox authorization became COMPLETE |
| Authorize and void | Passed | Sandbox authorization became VOID |
| Partial and remaining refund | Passed | JMD 400 plus JMD 600 on a JMD 1,000 sale |
| Webhook replay | Passed | Signed duplicate received and discarded; event logged once |
| Saved-card removal | Blocked | Provider classified both test cards as merchant billing cards |

The report is `batch-tests\report.json`. The test runner uses a local journal and refuses to repeat the batch when state already exists. Do not delete the journal or rerun mutating operations until the provider records have been reconciled. Recovery scripts are specific to the recorded run.

The duplicate guard and simulated errors do not prove production concurrency, real processor declines or crash recovery. The webhook receiver is a local harness and its duplicate cache is not a durable production ledger.

## Advantages and limitations

| Advantages | Limitations and costs |
|---|---|
| Embedded checkout can keep customers in the app | Widget loading, browser compatibility and authentication require testing |
| Tokenization supports repeat payments without retaining raw card data | Consent, removal, token security and provider restrictions need ongoing work |
| Sandbox supports lifecycle and webhook testing | Sandbox success does not establish live processor behavior |
| Authorization and capture can support variable delivery pricing | Holds, expiration and capture timing add complexity |
| Webhooks provide asynchronous updates | Delivery can be delayed, duplicated or out of order |
| JMD is supported in the v2 guide | Confirm actual merchant settlement currency, fees and availability |

Confirm fees, refund costs, chargeback handling, settlement timing, transaction limits and supported payment methods directly with DimePay. These may depend on the merchant agreement. Do not assume the sandbox reflects production pricing or approval.

## Edge cases and test matrix

| Scenario | Expected result |
|---|---|
| Customer double-clicks Request delivery | One durable attempt and at most one successful charge |
| Two devices pay the same delivery | Database lock or constraint prevents a second charge |
| Server stops after sending a charge | Reconciliation identifies the outcome before a retry |
| Browser closes after checkout | Webhook or scheduled reconciliation resolves payment |
| Customer returns before webhook arrives | UI shows pending until backend verification |
| Forged or modified webhook | Rejected with no state change |
| Duplicate or out-of-order webhook | No duplicate dispatch or backward state transition |
| Wrong customer submits a card token | Backend denies access before contacting DimePay |
| Browser changes price or currency | Server rejects the mismatch and uses its stored quote |
| Quote expires during checkout | Apply the documented business policy before charging |
| Card verification fails three times | Show failure and allow a fresh authorized request |
| Saved card is expired or removed | Offer another payment method and retain clear status |
| Additional authentication is required | Present the supported provider flow and keep delivery pending |
| Refund requested twice | Only the authorized remaining amount is refunded |
| Refund times out | Reconcile the refund before sending another |
| Provider returns 429 or 5xx | Back off where safe and reconcile ambiguous mutations |
| Webhook endpoint is down | Recover through retries or replay and periodic reconciliation |
| Secret rotates | New signatures verify without exposing the secret |
| Dispatch fails after payment | Retry dispatch without charging again |
| Chargeback arrives | Record the dispute and alert authorized staff before the deadline |
| JMD rounding or tax changes | Stored quote, provider amount and receipt agree |

Test mobile browsers, slow connections, blocked scripts, accessibility, keyboard navigation and widget loading failures. Include sandbox cases for cancellation and failed verification. Ask DimePay for approved processor-decline and authentication test scenarios where the published sandbox does not provide them.

## Troubleshooting

**401 or 403** — Confirm both keys belong to the same environment and account. Check process variables that may override the file and verify account permissions.

**404** — Check the API version, resource token and environment. Provider database IDs are not accepted in place of tokens.

**400 parameter_invalid** — Inspect the sanitized error parameter. Check required fields, amount types, state restrictions and token type. Card deletion may be blocked by billing or active subscriptions.

**402 card_error** — Keep the delivery unpaid. Offer another payment method or the supported authentication flow. Do not repeatedly retry a declined card.

**Checkout does not open** — Check the widget container, SDK version, client key, test flag, allowed origin, browser console and network requests. Verify the backend generated the signed payload. Check content security policy and browser extensions. Use hosted checkout as an available fallback if appropriate.

**Webhook signature fails** — Confirm raw bytes are preserved, the secret belongs to the registered endpoint and the signature header is read correctly. Check for secret rotation or proxy body rewriting.

**Webhook not arriving** — Verify the public HTTPS URL, endpoint activation, event filters, provider delivery history and tunnel status. A successful synthetic probe alone does not prove provider delivery.

**Charge status unknown** — Search by the stored provider token or supported reference filters. Do not issue another charge until the outcome is established.

## Production readiness checklist

- [ ] Confirm production merchant approval, credentials, enabled features and settlement terms.
- [ ] Separate sandbox and production configuration and verify the destination at startup.
- [ ] Replace local state files with a transactional database and enforce customer ownership.
- [ ] Implement durable payment attempts, concurrency control and reconciliation.
- [ ] Verify server-calculated prices, JMD rounding and receipt amounts.
- [ ] Test the complete delivery flow through the actual Package Boss application.
- [ ] Validate consent capture, withdrawal and card removal with the provider.
- [ ] Test declines, additional authentication, timeouts and process restarts.
- [ ] Test signature rejection, duplicate events, reordering and webhook recovery.
- [ ] Use a stable HTTPS webhook endpoint with durable event storage and monitoring.
- [ ] Restrict refund permissions and audit financial actions.
- [ ] Confirm PCI obligations and avoid storing card numbers or CVVs.
- [ ] Add alerts for unknown payments, failed webhooks, dispatch failures and reconciliation differences.
- [ ] Document support, refund, chargeback and incident procedures.
- [ ] Run a controlled production rollout with approved limits and a rollback plan.

## References

- [DimePay developer documentation](https://docs.dimepay.net/)
- [DimePay API v2 reference](https://docs.dimepay.net/apis/v2/dime-v2)
- [DimePay v2 OpenAPI specification and guides](https://docs.dimepay.net/_bundle/apis/v2/dime-v2.json?download=)
- [PCI SSC guidance on card verification codes](https://www.pcisecuritystandards.org/faqs/1280/)

The local SDK package README and test files describe the pinned implementation. Provider documentation can change. Review the current reference and merchant agreement before modifying production behavior.

