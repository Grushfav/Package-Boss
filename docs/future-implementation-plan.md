# Package Boss — Future Implementation Planning Inventory

**Date:** 25 December 2026  
**Status:** Planning inventory with confirmed product direction. Not a per-feature implementation spec. Remaining open details are finalized during the implementation of the phase that needs them.  
**Product scope:** Confirmed. Package Boss is becoming a true logistics marketplace: freight, Jamaica pickup/drop-off, restaurant merchants first, courier fleets, live tracking, in-app payments, and promotions.

This file organizes two batches of architecture notes, maps each item to the current Package Boss app, records decisions confirmed on 25 December 2026, and sets the implementation phases.

- Batch 1 (24 December 2026): telemetry, payments, trust, dispatch, catalog, courier onboarding, deferred design
- Batch 2 (25 December 2026): unified dashboard, promos and paid ads, in-tracking ads, event-driven notifications, DimePay auth/capture at the edge, React Native / Expo mobile
- Confirmed direction (25 December 2026): marketplace + fleets, Express with Flask phase-out, Cloudflare hybrid realtime, simultaneous iOS and Android

Related existing docs:

- [`docs/delivery-platform.md`](delivery-platform.md) — earlier local-delivery roadmap (assignments, partner fleets, merchant API)
- [`DimePay-Integration-Handbook.md`](../DimePay-Integration-Handbook.md) — current DimePay sandbox integration
- [`README.md`](../README.md) — live product and stack

---

## 1. Purpose and status

The source notes captured technical ideas across telemetry, payments, trust, dispatch, catalog management, dashboard navigation, promotions, notifications, mobile, and deferred design work.

This document:

- Keeps the original ideas intact
- Groups them into workstreams
- Records how each workstream relates to Package Boss today
- Records the product, actor, platform, and first-wave decisions confirmed on 25 December 2026
- Lists remaining mismatches and open details
- Breaks the work into 7 implementation phases

Confirmed and no longer open:

- Package Boss is a logistics marketplace, not courier-only freight
- Merchants/restaurants, courier groups, and drivers are in scope
- Express is the application backend; Flask is phased out
- Runtime is a hybrid of Express and Cloudflare Workers / Durable Objects for realtime
- Live tracking, payments throughout the app, and promotions throughout the app are in scope
- iOS and Android mobile versions are to be built simultaneously with this work

Still open, to be finalized in the phase that needs them: sale vs auth/capture, SoftPOS, paid ads vs first-party promotions, ads-user account, sea freight / SKU warehousing, and dispute remedies. See section 6.

---

## Confirmed product direction

Confirmed in planning discussion on 25 December 2026.

### Platform intent

Package Boss is heading toward a true logistics service. The existing freight platform stays. On top of it:

- Merchants, starting with restaurants, host stores on the platform so their items can be delivered to customers
- Customers can schedule pickups and drop-offs in Jamaica
- Courier groups and a Package Boss house fleet fulfill deliveries
- Live tracking is in scope
- Payment collection happens throughout the app
- Promotions appear throughout the app
- Existing systems and services are cleaned up as part of the first wave

### Users

Existing roles stay: `customer`, `clerk`, `admin`.

New users:

| Actor | Purpose |
|---|---|
| Merchant | Store or restaurant operator. Hosts a storefront, lists items, and has orders delivered to customers. Restaurants are first |
| Courier group | Third-party fleet. Onboards drivers and manages those drivers |
| Courier driver | Own login and own account. Receives and runs deliveries. Applies to Package Boss fleet drivers and courier-group drivers |
| Package Boss fleet | Internal house fleet in the same system as third-party groups |

An ads/sponsor user is **not decided**. Promotions can start with admin-managed campaigns. A separate ads login is finalized later if outside advertisers need to manage their own inventory.

A courier group and a driver are different users. The group manages the fleet. The driver signs in, runs jobs, and appears in live tracking.

### Warehouse packages into last-mile delivery

Overseas packages received in the US warehouse and brought to Jamaica stay on the current freight path. When packages are **ready for pickup**, they can go to delivery fleets for customer delivery.

Package Boss fleet is **first preference** for those house deliveries. Operations can control assignment flow and prioritize the house fleet when necessary. Third-party fleets remain available for overflow, coverage, or explicit assignment.

### Backend and realtime

- Application backend: **Express / Node**
- **Flask is phased out.** Remaining Flask commerce, wallet, local delivery, and schema ownership move to Express
- Runtime hybrid: **Express** for core business logic, **Cloudflare Workers and Durable Objects** for realtime paths that keep customer and driver experience fast

### Mobile

iOS and Android versions of this product are to be built **simultaneously** with the web/platform work, not as a later afterthought. Exact framework details from the notes (React Native / Expo) remain the working assumption unless a later mobile spec changes them.

### First wave

The first implementation wave is:

1. Clean up existing systems and services onto Express
2. Merchant accounts, restaurants first
3. Customer Jamaica pickup and drop-off scheduling
4. Fleet creation and fleet members, including driver logins
5. Unified dashboard
6. Payment integration across these services

Live tracking, ratings, disputes, paid ads, SoftPOS, and deeper telemetry follow after this wave works. Mobile iOS/Android proceeds in parallel with the wave rather than waiting for every later phase.

---

## 2. Current Package Boss baseline

Package Boss is a Fort Lauderdale → Kingston freight-forwarding platform. Customers receive a `BOSS-XXXXX` shipping ID, ship to a Florida warehouse address, and manage packages, billing, and Jamaica delivery from the customer portal.

### Stack

| Layer | Current choice |
|---|---|
| Frontend | Vite + React + TypeScript + Tailwind + PWA |
| Primary API | Express + TypeScript + Drizzle + JWT (`server/`) |
| Schema DDL | Flask-Migrate / Alembic (`backend/`) |
| Database | Neon PostgreSQL |
| Hosting | Render (`package-boss-frontend`, `package-boss-api`) |
| Files | Image-upload Cloudflare Worker; object storage for photos/invoices |
| Payments in progress | DimePay sandbox for package checkout |
| Native mobile | None today. Confirmed direction is simultaneous iOS and Android alongside the web PWA |

Cloudflare is used today for the image-upload worker. The main application runtime is Express on Render. DimePay webhooks currently arrive at Express, which verifies `X-Dime-Signature` before processing.

### Roles

| Role | Current access |
|---|---|
| `customer` | Dashboard, tracking, rates, billing, local delivery UI |
| `clerk` | Warehouse receive, status updates, photos |
| `admin` | Clerk management, metrics, payments, operations |

There is no `driver`, courier-group, `merchant`, or restaurant-operator role yet. Those are confirmed future users.

### Delivery products that already exist

| Product | Storage | Current behavior |
|---|---|---|
| Warehouse home delivery | `delivery_requests` | Customer requests delivery of received packages to a saved Jamaica address |
| Local / on-demand delivery (customer UI) | `local_deliveries` (Flask commerce models) | Customer books pickup → drop-off, pays from wallet, earns points. Admin can toggle the feature and advance status. These routes currently live on Flask |
| Logistics jobs | `logistics_jobs` | Table plus Express service/serializer exist: pickup/drop-off addresses, clerk assignment, free-text driver name/phone, cash payment default. No current Express or Flask routes or UI screens call this service |

Customer local-delivery statuses today:

`confirmed` → `picked_up` → `en_route` → `delivered` (plus `cancelled`)

Logistics job statuses today:

`pending` → `picked_up` → `in_transit` → `completed` (plus `cancelled`, `rejected`)

Current local-delivery size tiers:

| Size | Limit | Fee |
|---|---|---|
| Small | Up to 5 kg | J$500 |
| Medium | 5–15 kg | J$800 |
| Large | Over 15 kg | J$1,200 |

`local_deliveries` records `created_at`, `picked_up_at`, `en_route_at`, and `delivered_at`. It does not record assignment time, merchant arrival, or socket health.

### Payments today

- Package checkout: bank transfer, staff-recorded payment, and DimePay card checkout in progress
- DimePay package flow currently uses an immediate **sale** (`/payments/sale`), saved cards, webhooks, and refunds
- The DimePay handbook already notes authorization-then-capture as a possible later model
- Customer wallet top-up and local-delivery wallet debit exist in the Flask commerce service and customer UI
- Express is the primary API; wallet, points, and `local_deliveries` routes still live in the Flask commerce layer and are not mapped in the Express schema

### Customer dashboard, tracking, and messaging today

- Customer home is a freight dashboard: amount due, wallet/points, package stats, recent packages, and local-delivery entry when enabled
- Customer nav is package-centric: Dashboard, Profile, Pre-alerts, Packages, Wallet/Points, Rates, Pay online, Bank transfer, Notifications, Local delivery
- `/track` redirects to `/dashboard/packages`. Tracking is a package status timeline, with no live courier map
- Package statuses include `received`, `in_transit`, `customs`, `ready_for_pickup`, and `delivered`
- Admin announcements already provide a no-code CMS: audience, schedule, banner/modal/inbox display, targeting, and email/WhatsApp broadcast
- In-app notifications, package-update messages, email, and optional WhatsApp exist for package events
- Current freight is US → Jamaica air package shipping. Terms describe air freight. There is no sea-freight / AWB / container product
- Warehouse tools track customer packages through receive, status, billing, and departure. There is no SKU inventory or storage-space utilization product

### Observability today

- Admin KPI dashboard and package timelines
- Clerk package audit log (`audit_logs`)
- DimePay webhook event table and admin payment operations
- No delivery-leg telemetry pipeline, queue offload, or separate analytics database

### What does not exist yet

- Driver login, offer/accept dispatch, live GPS sockets
- Two-way ratings or support tickets from low scores
- Merchant/restaurant accounts, menus, modifiers, 86ing
- Marketplace splits or merchant settlement accounts
- SoftPOS / tap-to-pay
- Durable Object dispatch partitions
- Unified Freight / Local Courier / Warehousing tab shell
- Paid ad inventory, sponsored badges, frequency capping, or ad redirect tracking
- Live tracking screen with in-map ads
- Device push notifications, quiet hours, or per-shipment push throttles
- iOS and Android native clients
- Edge-node proof-of-delivery capture webhooks
- SKU warehousing, sea freight, or AWB tracking

---

## 3. Workstream inventory

### 3.1 Delivery operations, dispatch, and P2P tiers

**Intent from the notes.** Run a stateful hybrid dispatch engine so active drivers stay connected, jobs are offered by proximity, and unaccepted offers cascade. Add peer-to-peer parcel tiers with size, weight, and vehicle rules. Keep the courier UI simple while the driver is moving.

**Captured design points.**

- Real-time coordination with persistent driver connections, partitioned by geography
- Geolocation published to customer tracking and dispatch
- Dynamic bounding boxes around pickup locations
- Non-blocking offer cards with countdown timers; expiry re-queues to the next candidate
- Driver-safe mobile UI: critical routing and one-tap confirmation during movement
- P2P tiers:

| Tier | Limit | Transport | Use |
|---|---|---|---|
| Tier 1: Document & Small | Up to 2 kg; envelope / small bag | Motorbike, bicycle | Documents, keys, small retail |
| Tier 2: Standard Box | Up to 10 kg; standard parcel | Motorbike with carrier, sedan | Apparel, grocery packages |
| Tier 3: Oversized / Bulky | Up to 25 kg; cargo / multi-item | Sedan, SUV, van | Small furniture, bulk equipment |

**Current Package Boss counterpart.**

- Local delivery booking UI and admin status advance on `local_deliveries`
- `logistics_jobs` schema and unwired Express service, with clerk assignment and free-text external driver
- [`docs/delivery-platform.md`](delivery-platform.md) already proposes `delivery_assignments`, partner fleets, driver login, and a dispatch board
- Size tiers exist, with different kilogram breaks than the notes

**Confirmed direction.** Customers can schedule Jamaica pickups and drop-offs. Fulfillment uses the Package Boss house fleet and third-party courier groups. Warehouse packages that are ready for pickup can enter this delivery flow, with Package Boss fleet as first preference. Realtime coordination uses the Express + Cloudflare hybrid.

**Depends on.** Flask → Express cleanup and one job model.

**Open questions.** Finalize during Phase 2 implementation:

- Dispatch style: staff assign, driver accept with timers, or hybrid
- Whether P2P tiers replace the current Small/Medium/Large local-delivery sizes
- Whether first dispatch ships with live tracking or status timestamps first

---

### 3.2 Courier onboarding and verification

**Intent from the notes.** Onboard independent owner-operators and third-party fleets. Collect identity documents, attach couriers to a 3PL account, and grant dispatch eligibility by geo-zone.

**Captured design points.**

- License, motor vehicle registration, background clearance
- Fleet hierarchy for consolidated enterprise payouts and multi-driver oversight
- Automated authorization for designated operational geo-zones

**Current Package Boss counterpart.**

- Clerks are invited and permissioned by admin
- External drivers on the `logistics_jobs` model are free-text name and phone; that model is not currently exposed through API routes
- Delivery-platform roadmap proposes `delivery_partners` and `delivery_partner_users` with `parishes_served` and `vehicle_type`

**Confirmed direction.** Third-party courier groups onboard and manage their drivers. Package Boss also has its own house fleet. Every driver has their own login and manages their own account.

**Depends on.** Document storage and review workflow; Express user model for groups and drivers.

**Open questions.** Finalize during Phase 2 implementation:

- Who reviews documents: Package Boss admin, or a courier-group admin?
- Geo-zone shape: parishes, custom polygons, or the current Kingston/Portmore vs islandwide split
- When a courier becomes eligible for live offers

---

### 3.3 Payments and marketplace settlements

**Intent from the notes.** Keep DimePay as the primary online gateway under active testing. Evaluate Fygaro (NCB) and Fiserv (Scotiabank) for regional settlement, hosted checkout, and point-of-sale. Use SoftPOS later for driver on-demand payments, cash-on-delivery conversion, and merchant pop-ups. For marketplace checkout, hold funds, capture on delivery confirmation, retain platform fee, and settle the merchant automatically.

**Captured design points.**

Regional gateways:

| Gateway | Notes from the source |
|---|---|
| DimePay | Selected / active testing. Programmatic card payments and webhook settlement confirmation |
| Fygaro (NCB) | Hosted checkout and integrated POS |
| Fiserv (Scotiabank) | Enterprise acquiring across Caribbean territories |

SoftPOS: Fiserv and Fygaro SDKs so NFC phones can accept card taps without a dedicated reader.

Proposed platform-managed split:

1. Checkout records gross value, platform commission/delivery fee, and net merchant balance
2. Authorization hold at checkout; funds stay reserved during transit
3. Capture after the driver confirms drop-off
4. Captured net funds route to the merchant settlement account

Batch 2 adds a DimePay orchestration path:

- Express creates the authorization hold at order placement
- Delivery validation at edge nodes fires signed capture webhooks only after verified proof-of-delivery
- Edge functions validate HMAC signatures before traffic enters internal network boundaries
- Validated payloads forward over private routes to Express controllers for state updates
- The mobile client starts checkout against Express; capture stays server-side and off the client

**Current Package Boss counterpart.**

- DimePay sandbox is the in-progress integration path for package checkout
- Current DimePay implementation charges a sale when the customer pays for packages
- Handbook already documents capture, void, and refund APIs, and warns that holds expire
- Wallet is used for local delivery in the Flask commerce flow
- Package Boss is the merchant of record for its own freight and delivery fees today
- DimePay webhooks currently terminate on Express, which checks HMAC/`X-Dime-Signature` itself
- No Fygaro, Fiserv, SoftPOS, merchant payout ledger, edge capture worker, or proof-of-delivery capture trigger

**Confirmed direction.** Payment collection happens throughout the app: freight, Jamaica pickup/drop-off, and merchant/restaurant orders. DimePay remains the current integration path. Flask wallet/commerce moves to Express.

**Depends on.** Express payment APIs, job lifecycle, and merchant settlement rules. Capture-on-delivery and edge HMAC remain implementation details.

**Open questions.** Finalize during Phase 3 implementation:

- Sale vs auth-then-capture per product: freight, local delivery, restaurant orders
- Merchant of record and settlement for restaurant orders
- Fygaro / Fiserv as later POS or settlement options
- Wallet, cash, bank transfer, and card on one job
- Express-only webhook verification vs edge first hop
- Proof-of-delivery definition, and whether freight stays collect-before-delivery

---

### 3.4 Two-way ratings and trust

**Intent from the notes.** Customers rate couriers, and couriers rate customers. Low scores open a support ticket before churn.

**Captured design points.**

Review payload:

```json
{
  "order_id": "string",
  "author_id": "string",
  "target_id": "string",
  "author_role": "CUSTOMER | DRIVER",
  "rating": 5,
  "comment": "Optional free-text feedback",
  "tags": [
    "POLITE_COMMUNICATION",
    "ON_TIME_DELIVERY",
    "CLEAR_DIRECTIONS",
    "ACCURATE_ITEMS"
  ],
  "created_at": "ISO-8601 Timestamp"
}
```

- Rating: integer 1 to 5
- Tags: structured positive or negative patterns, including examples such as `DELIVERY_DELAY`, `UNRESPONSIVE_CUSTOMER`, `SECURE_PACKAGING`
- Optional remarks: free-form qualitative comment
- Ratings at or below a threshold (example: 2 stars) create a priority ticket in an internal support console

**Current Package Boss counterpart.** None. There is no review table, driver identity to rate, or support-console ticket flow.

**Depends on.** A real courier identity on the job; a completed-job state; a support inbox or admin queue.

**Open questions.**

- Can a customer also rate Package Boss or a merchant, or only the courier?
- Are tags role-specific?
- Is the threshold global, or different for customers and drivers?
- Who staffs the support console?

---

### 3.5 Telemetry, outlier detection, and analytics

**Intent from the notes.** Measure each delivery leg in milliseconds, correlate delays with socket health, and later move high-volume analytics off the transactional path.

**Captured design points.**

Operational legs:

| Phase | Data points | Diagnostic target |
|---|---|---|
| Dispatch latency | `order_created_at`, `driver_assigned_at`, dispatch iterations | Algorithm efficiency, fleet saturation |
| Pickup ingress | `driver_assigned_at`, `merchant_arrived_at`, `pickup_completed_at` | Driver transit, merchant prep delay |
| Transit and handoff | `transit_started_at`, `delivery_completed_at`, route updates | Traffic, GPS drift, drop-off verification |
| Socket health | Connection duration, heartbeat drops, reconnect counts | ISP degradation, device background suspension |

Long-term architecture, marked deferred in the notes:

- Ingest events through Cloudflare Queues
- Batch-consume into object storage (R2) and an analytical database (Neon Postgres)
- Keep production transactional queries isolated from analytics, audit, and anomaly detection

Deferred follow-up also listed: analytical DDL, including hypertables for time-series geospatial points.

**Current Package Boss counterpart.**

- `local_deliveries` already stores created / picked up / en route / delivered timestamps
- `logistics_jobs` stores requested, assigned, picked up, in transit, and completed timestamps
- Admin metrics cover warehouse volume, statuses, and payments
- No queue, no socket telemetry, no analytics database, no outlier jobs

**Depends on.** Stable job timestamps and assignment events. Socket metrics depend on a realtime driver connection existing.

**Open questions.**

- Which job model is the telemetry source of truth?
- Is `merchant_arrived_at` meaningful for Package Boss warehouse/local jobs, or only for merchant pickup?
- Can the first telemetry version write timestamps on the job and events table, with queues and a second database later?
- Timescale-style hypertables: required, or ordinary Postgres time indexes first?

---

### 3.6 Merchant catalog, restaurant setup, and menu management

**Intent from the notes.** Give a merchant back office live inventory control: categories, nested items, modifier groups, stock toggles, 86ing, time-based category display, promotions, tags, and operational badges.

**Captured design points.**

- Taxonomy: categories containing items with modifier groups (choice sets, mandatory add-ons, optional extras)
- Inventory: stock levels, instant 86ing, time-based category rules
- Display: promotional discounts, tags such as `Bestseller` and `Vegetarian`, badges such as `Kitchen Busy` and `Accepting Orders`

**Current Package Boss counterpart.** None. Package Boss does not operate restaurants or merchant menus. Pre-alerts store a free-text `merchant` name for US shopping packages, which is a different concept.

**Confirmed direction.** Merchant accounts are in scope. Restaurants are first. Merchants host stores on the platform so items can be delivered to customers. Other store types can reuse the merchant account later.

**Depends on.** Merchant user model, catalog, and payment integration in the first wave.

**Open questions.** Finalize during first-wave merchant implementation:

- Exact restaurant catalog depth for v1: full modifiers/86ing, or a smaller first menu model
- Merchant settlement timing and merchant-of-record rules
- Whether catalog checkout uses the same payment path as freight and local delivery

---

### 3.7 Deferred technical priorities from the notes

The source listed these as immediate subsequent design work:

1. **Analytics database schema** — DDL for analytical event streaming in Neon Postgres, including hypertable configurations for time-series geospatial points
2. **Payment state transition mapping** — deterministic charts from order states (`PENDING`, `ACCEPTED`, `ARRIVED`, `DELIVERED`, `CANCELLED`) to DimePay authorizations, captures, cancellations, and partial refunds
3. **Delivery exception and dispute lifecycles** — missing items, uncollected drop-offs, merchant cancellations, fraudulent chargebacks; payload validation and admin tooling

Batch 2 restates the same deferred work as next steps:

- Specify state-machine transitions and operational handling for the Delivery Exception Lifecycle, including failed attempts and missing customs docs
- Finalize arbitration, escrow release policies, and customer balance resolution flows within the Dispute Lifecycle

These stay deferred until job states, payment model, and product scope are chosen. The listed order states do not match current Package Boss statuses. Escrow and customer-balance resolution also depend on whether wallet credit, card refund, or both are the remedy.

---

### 3.8 Navigation and unified dashboard layout

**Intent from the notes.** Provide one shell with top-level tabs for Freight Forwarding, Local Courier, and Warehousing, defaulting to a Unified Overview. Freight metrics take priority. Deep links jump into courier dispatch or warehouse SKU tables. The notes do not say whether this shell is for customers, staff, or both.

**Captured design points.**

- Top-level tabs:
  - Freight Forwarding: US to Jamaica air and sea freight
  - Local Courier: point-to-point on-demand and scheduled domestic parcel delivery
  - Warehousing: real-time inventory, SKU counts, and storage space utilization
- Default view: Unified Overview aggregating active freight, domestic courier jobs, and critical warehouse stock
- Layout hierarchy:
  - Global service summary cards for all active services
  - Primary metric priority: freight figures such as active AWB counts, customs holds, estimated flight arrival times
  - Contextual navigation into Local Courier dispatch or Warehousing SKU tables

**Current Package Boss counterpart.**

- Customer dashboard already aggregates freight package stats, amount due, wallet, and local delivery
- Navigation is a sidebar/package portal, not Freight / Courier / Warehousing tabs
- Freight today is air package shipping. There are no AWB counts, sea freight, or flight-arrival estimates in the product
- Warehouse is staff tooling for customer packages, not a customer SKU inventory product
- Local courier exists as a customer booking flow, not a dispatch view

**Confirmed direction.** A unified dashboard is part of the first wave, covering freight, Jamaica pickup/drop-off, merchant/restaurant work, and fleet operations as those services come online.

**Depends on.** First-wave services existing on Express.

**Open questions.** Finalize during dashboard implementation:

- Customer vs staff vs merchant vs fleet views of the unified shell
- Whether Warehousing in the tabs means the current package warehouse or a later SKU product
- Whether freight metrics stay package-based until sea freight / AWB is decided
- Whether Unified Overview replaces the current dashboard home

---

### 3.9 Promotional cards and paid ad slots

**Intent from the notes.** Add consumer-style promo carousels and paid sponsor inventory, managed without deploys, with organic promos isolated from paid campaigns.

**Captured design points.**

- Horizontally scrollable carousels, above the fold or between service summary modules
- Auto-rotation with manual swipe override
- Content categories: partner food and beverage, freight specials, ancillary services (customs brokerage, marine cargo insurance, storage add-ons), retention (loyalty, volume credits, referrals), paid sponsor inventory
- Deep linking: restaurant promos to vendor catalog webviews; platform promos to pre-filled checkout; paid sponsors through redirect tracking to external destinations
- CMS rule engine: isolation of first-party promos vs paid ads; no-code campaign toggles, start/stop windows, audience tags; per-user frequency capping; visible Sponsored badges

**Current Package Boss counterpart.**

- Admin announcements already support schedule, audience, targeting, and banner/modal/inbox display
- Wallet points exist as a simple loyalty balance
- No carousel, paid ads, Sponsored badge, impression caps, redirect tracker, restaurant catalog webview, or marine insurance product

**Confirmed direction.** Promotions appear throughout the app. Restaurant promotions become useful once merchant catalogs exist. A dedicated ads user is undecided.

**Depends on.** Unified dashboard; merchant catalog for restaurant promos; announcement CMS as the likely starting point.

**Open questions.** Finalize during promotions implementation:

- Extend announcements into the promo CMS, or add a separate paid inventory
- Whether paid sponsor slots ship in the first promotions cut
- Whether a separate ads user is needed
- Whether freight specials apply to current package rates

---

### 3.10 In-tracking ads and event-driven notifications

**Intent from the notes.** Monetize live tracking with high-intent ads, and send milestone push notifications that deep-link back into that tracking screen, with quiet hours and daily caps.

**Captured design points.**

- Live tracking ad placement inside the real-time courier map and milestone tracking screen
- Asynchronous status worker consuming message-bus updates to dispatch actionable push payloads
- Milestone triggers:
  - Dispatch: carrier pickup and warehouse departure
  - Customs clearance: port entry, inspection completion, duties payment confirmation
  - Local delivery arrival: final-mile out-for-delivery alerts and proximity radius triggers
- Push payloads embed universal links into the ad-enabled live tracking screen
- Device-level quiet hours for non-urgent notifications
- Hard throttle limits on daily push notifications per active shipment

**Current Package Boss counterpart.**

- Package status timeline on the customer packages pages
- In-app notifications, email, and optional WhatsApp on package events
- Warehouse departure and customs statuses already exist as package workflow states
- No live courier map, proximity alerts, device push, quiet hours, per-shipment push caps, or ads on tracking
- `/track` currently redirects into the authenticated packages list

**Confirmed direction.** Live tracking is in scope. Realtime updates use the Express + Cloudflare hybrid. In-tracking ads remain optional until promotions/ads are specified.

**Depends on.** Job events, driver location, notification channels, and mobile clients.

**Open questions.** Finalize during Phase 5 implementation:

- First tracking cut: live map vs richer milestone timeline
- Primary channel: device push, WhatsApp, email, in-app, or a mix
- Whether freight tracking stays login-gated
- Whether ads appear on tracking, and whether they are allowed on customs or payment-critical screens

---

### 3.11 Mobile implementation (React Native and Expo)

**Intent from the notes.** Ship iOS and Android from React Native and Expo, sharing dashboard, promo carousel, tracking, push, and payment initiation with the planned web architecture.

**Captured design points.**

- React Native with Expo for unified iOS and Android builds
- Top-level tabs for Freight Forwarding, Local Courier, and Warehousing, defaulting to Unified Overview
- Native horizontal paging carousels wired to deep links
- Expo Notifications for Dispatch, Customs Clearance, and Local Delivery Arrival
- Expo Router / Universal Links opening push alerts into live tracking with sponsored placements
- Quiet hours and frequency caps respected on device
- Live tracking via polling or WebSocket/SSE against Express
- Sponsored ad slot in the live tracking view
- Client creates DimePay authorization holds through Express; capture remains server-side after edge signature validation

**Current Package Boss counterpart.**

- Vite React PWA with install prompt and some offline caching
- DimePay Web SDK checkout in the browser
- No Expo app, native tabs, Expo Notifications, or Universal Links

**Confirmed direction.** iOS and Android versions are built simultaneously with the platform work. The PWA remains the current web client while native apps are built. React Native / Expo is the working assumption from the notes.

**Depends on.** Express APIs for freight, merchants, courier jobs, payments, dashboard, and later live tracking.

**Open questions.** Finalize during mobile implementation:

- Whether native replaces the PWA or ships as a second client
- First native feature cut vs full parity with web
- Polling vs sockets for the first live-tracking mobile release

---

## 4. Cross-cutting mismatches

These compare the original notes and confirmed direction with the app as it exists today. They are recorded so later specs start from the live baseline.

### Runtime

| Notes assume | App today |
|---|---|
| Hybrid Express + Cloudflare Workers / Durable Objects for realtime | Express API on Render; Cloudflare used for image upload |
| Cloudflare Queues + R2 + analytical Neon for telemetry | Neon transactional DB; Cloudflare Worker for image upload |
| Persistent driver WebSockets | Request/response HTTP; no driver socket layer |
| Edge functions validate webhook HMAC, then forward privately to Express | DimePay webhooks terminate on Express, which verifies the signature |
| Simultaneous iOS and Android apps | Vite React PWA only |
| Live tracking | Package status timeline; `/track` redirects to `/dashboard/packages` |
| Flask phased out; Express owns commerce and schema path | Wallet, local delivery, and Alembic DDL still involve Flask |

### Money flow

| Notes assume | App today |
|---|---|
| Marketplace merchant-of-record split | Package Boss charges its own customers |
| Auth hold at checkout, capture on drop-off | DimePay package checkout uses immediate sale |
| Automatic merchant settlement account | No merchant payout ledger |
| SoftPOS on driver devices | No in-person card acceptance |
| Capture only after verified proof-of-delivery | Package charges are collected before Jamaica delivery |
| Escrow release and customer balance resolution in disputes | Refunds exist for DimePay package payments; wallet is a separate Flask ledger |

### Job lifecycle

| Notes | Local delivery UI | Logistics jobs |
|---|---|---|
| `PENDING` | `confirmed` | `pending` |
| `ACCEPTED` | — | clerk assigned / driver confirmed |
| `ARRIVED` | — | — |
| `DELIVERED` | `delivered` | `completed` |
| `CANCELLED` | `cancelled` | `cancelled` / `rejected` |

Pickup and transit in the live apps use `picked_up` plus `en_route` or `in_transit`.

### Size tiers

| Notes (P2P) | Local delivery UI today |
|---|---|
| 2 kg / 10 kg / 25 kg | 5 kg / 15 kg / over 15 kg |

### Actors

| Notes | App today |
|---|---|
| Customer, merchant, courier group, driver, Package Boss fleet | `customer`, `clerk`, `admin` |
| Courier rates customer | No driver account |
| Merchant settlement | No merchant account |
| Driver own login | Free-text driver name/phone on unwired `logistics_jobs` |

### Dual local-delivery models

The customer UI and admin panel use `local_deliveries` through Flask commerce routes. The Express schema and an unwired service also contain `logistics_jobs`. Delivery-platform.md already recommends evolving toward one job model. Later dispatch, telemetry, ratings, and payment mapping need one source of truth.

### Express vs Flask commerce

Wallet, points, notifications, and `local_deliveries` are implemented in Flask. Express is the primary API and does not currently expose those commerce routes. Confirmed direction is to phase Flask out and convert these services to Express. Local Vite development proxies `/api` to Express, so this cleanup is first-wave work.

### Product surface

| Notes assume | App today |
|---|---|
| Freight Forwarding includes air and sea, AWB counts, flight ETAs | US → Jamaica air package shipping |
| Warehousing means SKU counts and storage utilization | Staff warehouse for customer packages |
| Unified Overview across freight, courier, and SKU stock | Customer home focused on packages, wallet, and optional local delivery |
| Restaurant promo webviews and meal checkout | No merchant catalog |
| Paid sponsor inventory with frequency caps | Operational announcements, not ads |
| Device push with quiet hours | In-app, email, and optional WhatsApp |

### Notification channels

| Notes assume | App today |
|---|---|
| Event-driven device push from a message bus | Status emails, WhatsApp, and in-app notifications |
| Universal links into an ad-enabled tracking screen | Authenticated package pages |
| Quiet hours and daily per-shipment throttles | No device-level notification preferences |

---

## 5. Implementation phases

The work breaks into **7 implementation phases**. Open details are finalized during the phase that needs them. iOS and Android are built **simultaneously** with these phases, against the Express APIs as they land.

### First wave

Phases 1–3, plus the first unified dashboard, are the first wave:

1. Clean up existing systems onto Express
2. Restaurant merchant accounts
3. Jamaica pickup and drop-off
4. Fleet and members
5. Unified dashboard
6. Payment integration across these services

### Phase 1 — Platform foundation

Finish Flask → Express, including wallet, points, notifications, local delivery, and the schema path. Establish one job model. Add merchant, courier-group, and driver account types. Keep current freight working.

**Done when:** freight, wallet, and local delivery run on Express, and the new actor types exist.

### Phase 2 — Merchants, courier jobs, and fleets

Restaurant merchant accounts and catalogs first. Customer Jamaica pickup/drop-off. Package Boss fleet and third-party courier groups. Driver logins. Warehouse ready-for-pickup packages can enter fleet delivery, with house-fleet priority and ops control.

**Done when:** a restaurant can host a store, a customer can schedule Jamaica pickup/drop-off, a fleet can add drivers, and drivers can sign in and complete a job.

### Phase 3 — Payments across services

Collect payment for freight, local delivery, and restaurant orders. Map payment states to job states. Wire webhooks, refunds, and wallet/card/cash as decided in this phase.

**Done when:** customers can pay in-app for the first-wave services, and each payment path has an explicit state chart.

### Phase 4 — Exceptions, disputes, and trust

Failed attempts, missing customs docs, uncollected drop-off, chargebacks, balance resolution, then two-way ratings and low-score support tickets.

**Done when:** ops can resolve a broken delivery or payment, and completed jobs can be rated.

### Phase 5 — Live tracking, notifications, and telemetry

Live tracking on the Express + Cloudflare hybrid. Milestone notifications. Leg timestamps and basic outlier flags. Queues and a separate analytics database only after volume justifies them.

**Done when:** customers and drivers can follow an active job live, and ops can see where time is being lost.

### Phase 6 — Unified dashboard, promotions, and ads

Unified overview and service navigation for the live product surface. Promotions throughout the app. Paid sponsor inventory and a possible ads user only if still wanted after first-party promotions work.

**Done when:** users see one dashboard, and campaigns can be managed without a deploy.

### Phase 7 — Remaining expansion

SoftPOS, deeper Durable Object realtime if not already required by earlier phases, sea freight / SKU warehousing if those products are confirmed, and any leftover native parity work.

**Done when:** each kept expansion has its own spec and can ship without rewriting Phases 1–6.

[`docs/delivery-platform.md`](delivery-platform.md) remains the closest existing draft for fleet assignment and partner drivers. This plan does not replace that roadmap; it places it inside Phases 1 and 2.

---

## 6. Decisions

### Resolved on 25 December 2026

1. Product scope: logistics marketplace — freight, Jamaica pickup/drop-off, restaurant merchants first, courier fleets
2. Users: keep `customer` / `clerk` / `admin`; add merchants, courier groups, and drivers with their own logins
3. Fulfillment: Package Boss house fleet plus third-party courier groups; house fleet first preference on ready-for-pickup warehouse deliveries; ops can control flow
4. Backend: Express; Flask phased out
5. Realtime: hybrid Express + Cloudflare Workers / Durable Objects
6. Live tracking: in scope
7. Payments: collected throughout the app
8. Promotions: throughout the app
9. First wave: Express cleanup, restaurant merchants, Jamaica pickup/drop-off, fleets and members, unified dashboard, payments
10. Mobile: iOS and Android built simultaneously with the platform work

### Still open — finalize during the phase that needs them

1. One job model details: how `local_deliveries` and `logistics_jobs` converge
2. Dispatch style: staff assign, driver accept with timers, or hybrid
3. Payment model: sale vs auth-then-capture per product
4. Merchant of record and restaurant settlement
5. Gateway strategy beyond DimePay: Fygaro / Fiserv / SoftPOS timing
6. Size taxonomy: current local-delivery sizes vs P2P tiers
7. Dashboard warehousing tab: current package warehouse vs later SKU product
8. Sea freight, AWBs, and flight ETAs
9. Native apps as second client vs PWA replacement; React Native / Expo confirmation
10. Paid ads vs first-party promotions; whether an ads user is needed
11. Notification channels, quiet hours, and caps
12. Webhook path: Express vs edge first hop
13. Proof-of-delivery definition, and freight collect-before-delivery
14. Dispute remedies: card refund, wallet credit, escrow hold, or a mix
15. Ratings, telemetry database isolation, and analytics hypertables timing

---

## 7. Source notes (preserved)

The following preserves both planning batches, lightly cleaned for headings and the broken review-schema fence. Ideas are unchanged. Sections 7.1–7.6 are batch 1. Sections 7.7–7.12 are batch 2. Section 7.13 records the 25 December 2026 confirmation discussion.

### 7.1 Telemetry, outlier detection, and analytics pipeline

**Operational leg telemetry.** To maintain service reliability and diagnose system delays, the platform tracks millisecond-level telemetry across each distinct delivery phase:

- Creation to assignment: driver availability, proximity matchmaking latency, and dispatch algorithm delay
- Assignment to pickup: driver transit duration to the merchant against historical expected transit time (ETA)
- Transit to drop-off: total transit duration compared against routing estimates to flag environmental and traffic anomalies
- Socket stability correlation: delivery legs against WebSocket drop rates and reconnection attempts to isolate routing latency from device-level socket degradation

| Phase metric | Data points logged | Primary diagnostic target |
|---|---|---|
| Dispatch latency | `order_created_at`, `driver_assigned_at`, dispatch iterations | Dispatch algorithm efficiency, fleet saturation |
| Pickup ingress | `driver_assigned_at`, `merchant_arrived_at`, `pickup_completed_at` | Driver transit routing, merchant prep delays |
| Transit and handoff | `transit_started_at`, `delivery_completed_at`, route updates | Traffic anomalies, GPS drift, drop-off verification |
| Socket health | Connection duration, heartbeat drops, reconnect counts | Local ISP degradation, device background suspension |

**Long-term analytics architecture (deferred execution).** To prevent telemetry workloads from degrading edge runtime performance:

- Event ingestion: event payloads offloaded into Cloudflare Queues to decouple ingestion from critical-path transactional services
- Batch processing: Cloudflare Workers consume queues in batches, piping raw audit logs into object storage (e.g., Cloudflare R2) and structured event tables within a dedicated analytical database (e.g., Neon Postgres)
- Isolation guarantee: production transactional databases remain isolated from high-volume analytical queries, audit logs, and anomaly detection workloads

### 7.2 Payments and marketplace settlements

**Regional gateway evaluation.**

- DimePay (selected / active testing): primary online payment gateway. Programmatic card payments and webhook-driven settlement confirmation
- Fygaro (NCB): regional settlement gateway with hosted checkout flows and integrated point-of-sale support
- Fiserv (Scotiabank): enterprise processor offering merchant acquisition and payment infrastructure across Caribbean territories

**Contactless tap-to-pay (SoftPOS).** Both Fiserv and Fygaro provide SoftPOS SDKs enabling NFC-capable mobile devices to accept physical card taps without dedicated card-reader hardware. Designated for driver on-demand payments, roadside cash-on-delivery conversions, and merchant pop-up operations.

**Platform-managed flow and automated splits.** Centralized merchant-of-record split model:

```
Customer Checkout
        │
        ▼
[DimePay Auth Hold] ──(Deduction)──> Platform Fee / Margin (Retained)
        │
        ▼ (Triggered on delivery confirmation)
[DimePay Capture Webhook]
        │
        ▼
Merchant Settlement Account (Automated Payout Balance)
```

1. Transaction split: upon checkout, the gross transaction value accounts for the platform commission/delivery fee and the net merchant balance
2. Authorization hold model: transactions are authorized at checkout rather than captured immediately. Funds remain reserved on the cardholder's issuer account during transit
3. Triggered capture: the capture API call executes programmatically via webhook triggers once the delivery driver confirms drop-off at the destination coordinates
4. Merchant routing: captured net funds transfer automatically to the merchant's designated settlement account, preventing manual reconciliation cycles

### 7.3 Two-way rating and trust system

**Bidirectional accountability.** Customers submit reviews for delivery couriers, and couriers log evaluations for customer interactions.

**Review schema definition.** Reviews are captured through an atomic payload schema:

```json
{
  "order_id": "string",
  "author_id": "string",
  "target_id": "string",
  "author_role": "CUSTOMER | DRIVER",
  "rating": 5,
  "comment": "Optional free-text feedback",
  "tags": [
    "POLITE_COMMUNICATION",
    "ON_TIME_DELIVERY",
    "CLEAR_DIRECTIONS",
    "ACCURATE_ITEMS"
  ],
  "created_at": "ISO-8601 Timestamp"
}
```

- Rating value: integer scale from 1 to 5 stars
- Structured tags: categorical tag arrays identifying recurring positive or negative operational patterns (e.g., `DELIVERY_DELAY`, `UNRESPONSIVE_CUSTOMER`, `SECURE_PACKAGING`)
- Optional remarks: free-form string limited to contextual qualitative commentary

**Automated triage and support thresholds.** The ingestion pipeline evaluates submitted ratings against automated alert triggers. Ratings falling at or below a predetermined threshold (e.g., ≤ 2 stars) generate an automated priority ticket in the internal support console, prompting customer success intervention prior to customer or driver churn.

### 7.4 Fulfillment, dispatch, and peer-to-peer deliveries

**Stateful hybrid dispatch engine.** The real-time coordination engine runs on Cloudflare Workers leveraging Cloudflare Durable Objects to guarantee strongly consistent, localized state management:

- WebSocket routing: active drivers maintain persistent WebSocket connections to edge Durable Objects matching their active spatial partition
- Low-latency updates: geolocation coordinates publish over open sockets, syncing customer live-tracking views and backend dispatch instances with minimal round-trip latency
- Driver-safe UI: mobile courier interfaces suppress complex non-essential interactions during active movement states, surfacing critical routing decisions and one-tap confirmations

**Dispatch boundary mechanics.**

- Proximity radii: the dispatch engine enforces dynamic bounding boxes around pickup locations, querying only active drivers located within a strict radial zone
- Offer timers: dispatched orders present a non-blocking assignment card with an automated countdown timer. If unaccepted upon expiration, the system re-queues and cascades the offer to the next optimal driver candidate

**Peer-to-peer (P2P) delivery tiers.**

| Tier identifier | Package dimensions / weight limit | Transport vector | Target use case |
|---|---|---|---|
| Tier 1: Document & Small | Up to 2 kg; envelope / small bag | Motorbike, bicycle | Documents, keys, small retail items |
| Tier 2: Standard Box | Up to 10 kg; standard parcel box | Motorbike (carrier), sedan | Apparel, multiple grocery packages |
| Tier 3: Oversized / Bulky | Up to 25 kg; cargo / multi-item | Sedan, SUV, van | Small furniture, bulk equipment |

### 7.5 Restaurant setup, menu management, and courier onboarding

**Restaurant and menu management.** The merchant back-office provides fine-grained controls over live restaurant inventories:

- Taxonomy and hierarchies: category definitions containing nested items with customizable modifier groups (e.g., choice sets, mandatory add-ons, optional extras)
- Inventory and availability: real-time toggles for stock levels, instant item 86ing (disabling sold-out items), and time-based category display rules
- Promotion and display flags: promotional discount attributes, custom tags (`Bestseller`, `Vegetarian`), and automated operational state badges (`Kitchen Busy`, `Accepting Orders`)

**Courier onboarding and verification.** The courier ingestion pipeline supports independent owner-operators and aggregated third-party fleets:

- Identity verification: ingestion of driver documentation (license, motor vehicle registration, background clearance)
- Fleet hierarchy: ability to associate couriers with a third-party logistics (3PL) provider account for consolidated enterprise payouts and multi-driver oversight
- System provisioning: automated authorization for dispatch eligibility across designated operational geo-zones

### 7.6 Deferred technical priorities

The following architectural components are slated for immediate subsequent work cycles:

- Analytics database schema definition: drafting DDL schemas for analytical event streaming in Neon Postgres, including hypertable configurations for time-series geospatial points
- Payment state transition mapping: constructing exhaustive deterministic state charts mapping intermediate order states (`PENDING`, `ACCEPTED`, `ARRIVED`, `DELIVERED`, `CANCELLED`) to explicit DimePay webhook authorizations, captures, cancellations, and partial refunds
- Delivery exception and dispute lifecycles: specifying systematic resolution protocols, payload validation, and administrative tooling for edge cases such as missing items, uncollected drop-offs, merchant cancellations, and fraudulent chargeback disputes

### 7.7 Navigation and unified dashboard layout

**Top-level tabs.**

- Freight Forwarding: cross-border logistics managing US to Jamaica air and sea freight shipments
- Local Courier: point-to-point on-demand and scheduled domestic parcel delivery
- Warehousing: real-time inventory tracking, SKU counts, and storage space utilization

**Default view.** A Unified Overview dashboard aggregating active freight, domestic courier jobs, and critical warehouse stock levels into a single interface.

**Layout hierarchy.**

- Global Service Summary: high-level status cards for all active services running in parallel
- Primary Metric Priority: prioritizes Freight Forwarding key figures (active AWB counts, customs holds, estimated flight arrival times)
- Contextual Navigation: dedicated deep-action links to route users directly into full Local Courier dispatch views or granular Warehousing SKU tables

### 7.8 Promotional cards and paid ad slots

**Card format and placement.**

- Horizontally scrollable carousels structured after standard consumer delivery platforms (e.g., DoorDash, Amazon)
- Positioned either above the fold as a primary header banner or nested between core service summary modules
- Supports programmatic auto-rotation with manual user swipe override

**Content categories.**

- Partner Food & Beverage: restaurant promotions and curated meal offerings
- Freight Specials: seasonal volume discounts and container consolidation rates
- Ancillary Services: third-party customs brokerage, marine cargo insurance, and storage add-ons
- Customer Retention: tiered loyalty perks, volume credits, and referral bonuses
- Paid Sponsor Inventory: dedicated commercial slots serving dynamic third-party advertisements to drive auxiliary platform revenue

**Deep linking.**

- Restaurant promotions route directly into vendor catalog webviews
- Platform promotions invoke native, pre-filled checkout workflows
- Paid sponsor placements route through redirect tracking services directly to external destinations

**CMS rule engine.**

- Inventory Segmentation: complete data isolation between first-party organic promos and paid ad campaigns
- No-Code Management: operations personnel can toggle campaigns, configure start/stop timeframes, and tag audience segments without deployment pipelines
- Impression Governance: strict frequency capping per user ID and clear visual "Sponsored" badges to maintain interface trust and prevent visual fatigue

### 7.9 In-tracking ads and event-driven notifications

**Live tracking ad placement.** High-intent ad placement rendered directly inside the real-time courier map and milestone tracking screen, monetizing peak session engagement.

**Event-driven push engine.**

- Asynchronous status worker consuming message bus updates to dispatch actionable push payloads
- Targeted milestone delivery triggers:
  - Dispatch: carrier pickup and warehouse departure events
  - Customs Clearance: port entry, inspection completion, and duties payment confirmation
  - Local Delivery Arrival: final-mile out-for-delivery alerts and proximity radius triggers
- All push payloads embed universal links routing directly into the ad-enabled live tracking screen

**User experience safeguards.**

- Configurable device-level quiet hours to hold non-urgent notifications
- Hard throttle limits on daily push notifications per active shipment

### 7.10 Payment and webhook architecture (DimePay)

**Authorization and capture flow.**

- Initial charge authorization is processed and held through the Express backend service upon order placement
- Delivery validation occurs at edge nodes, which fire signed capture webhooks only upon verified proof-of-delivery (POD) submission

**Data integrity and security.**

- Cryptographic HMAC signature validation executed via edge functions before traffic enters internal network boundaries
- Validated payloads are forwarded over private routes to internal Express controllers for state updates

### 7.11 Mobile implementation (React Native and Expo)

**Cross-platform framework.** React Native with Expo for unified iOS and Android builds, sharing navigation, promotional card UI, and tracking components across platforms.

**Dashboard and carousel UI.**

- Top-level tab navigation for Freight Forwarding, Local Courier, and Warehousing, defaulting to the Unified Overview screen
- Native horizontal paging / swipeable carousels for promotional cards and paid ad slots, wired to deep-linking handlers (vendor menus, meal order flows, external sponsor URLs)

**Push notifications and deep linking.**

- Expo Notifications (`expo-notifications`) integrated with the event-driven push engine for milestone alerts (Dispatch, Customs Clearance, Local Delivery Arrival)
- Deep-link routing via Expo Router / Universal Links to open push alerts directly into the live tracking screen with sponsored ad placements
- Respect user-configured quiet hours and frequency caps on device

**Live tracking and in-tracking ads.**

- Real-time status updates via polling or WebSocket/SSE synced with the Express backend
- Sponsored ad banner/card slot embedded within the live tracking view during active deliveries

**Payment flow integration.**

- Client initiates checkout against the Express backend to create initial DimePay authorization holds
- Final capture is handled server-side via edge workers upon delivery confirmation, keeping webhook signature validation strictly off the client

### 7.12 Next steps from batch 2

- Specify the state-machine transitions and operational handling for the Delivery Exception Lifecycle (e.g., failed attempts, missing customs docs)
- Finalize arbitration, escrow release policies, and customer balance resolution flows within the Dispute Lifecycle

### 7.13 Confirmed discussion notes (25 December 2026)

- Package Boss is becoming a true logistics service / marketplace
- Merchants, starting with restaurants, host stores so items can be delivered to customers
- Customers can schedule Jamaica pickups and drop-offs
- Courier groups onboard and manage their drivers
- Drivers have their own logins and manage their own accounts
- Package Boss has its own fleet
- Warehouse packages ready for pickup can go to delivery fleets; Package Boss fleet is first preference; ops can control flow
- Existing users remain: customer, clerk, admin
- Ads user is undecided and can be finalized later
- Live tracking is in scope
- Payments are collected throughout the app
- Promotions appear throughout the app
- Express is the backend; Flask is phased out
- Hybrid Express + Cloudflare Workers / Durable Objects for realtime customer and driver experience
- First wave: Express cleanup, restaurant merchants, Jamaica pickup/drop-off, fleets and members, unified dashboard, payment integration
- iOS and Android mobile versions are built simultaneously with this work
