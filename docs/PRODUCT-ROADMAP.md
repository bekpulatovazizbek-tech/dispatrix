# Dispatrix: product plan

## Product direction

**Dispatrix is a shared operations workspace for small and medium freight teams.** Its first job is to help a dispatcher answer, within a few seconds: what is moving, what needs attention, and what action should happen next.

The initial customer is a road-freight company that currently coordinates work through spreadsheets, calls, and messaging apps. The first release should reduce missed updates and duplicate data entry without asking drivers to change their habits on day one.

Design for international use from the start: use stable IDs, explicit time zones, units and currencies, company-scoped records, and translation-ready interface copy. Start with Russian for the first users in Central Asia; add Uzbek, Kazakh, and English after validating the core workflows.

## Product rules

1. **Make the next action obvious.** A dashboard should prioritize exceptions and unassigned work, not decorative charts.
2. **Keep an auditable event history.** Status changes, assignments, document uploads, and edits need an actor and timestamp.
3. **Make uncertainty visible.** Planned, manually entered, simulated, and GPS-reported values must look different. Never imply demo coordinates are live tracking.
4. **Work with imperfect connectivity.** Preserve drafts locally and show when a change has not reached the server. Do not silently claim that unsynced data is saved.
5. **Adopt progressively.** A dispatcher can start with orders and trips; drivers can keep using existing channels until the company opts into a bot or mobile workflow.
6. **Protect customer and driver data by default.** Company membership must be checked on the server and in the database; secrets never belong in browser code or Git.
7. **Earn automation.** Use rules and transparent recommendations before introducing AI. Recommendations must show the facts behind them and require human confirmation for operational actions.

## Delivery sequence

### Stage 0 — Product and technical foundation (complete)

- Establish the Next.js and TypeScript project.
- Create a responsive dispatcher dashboard with clearly labeled sample data.
- Keep external services, billing, and credentials out of the first build.
- Write down product boundaries and staged acceptance criteria.

**Exit:** the app runs locally, its sample-data status is clear, and no screen suggests that simulated locations, authentication, or persistence are already real.

### Stage 1 — Clickable local prototype (in progress)

- Dashboard, Orders, Trips, Drivers, Fleet, Map, Documents, Notifications, Analytics, and Settings navigation.
- Create and edit orders; validate required fields and show clear empty, loading, and error states.
- Assign a demo driver and vehicle; prevent assigning unavailable resources twice.
- Change trip status through a defined transition flow; record a visible timeline.
- Search across order ID, cargo, customer, route, driver, and truck; add practical status/date filters.
- Use realistic but explicitly synthetic Central Asian sample records.
- Save prototype changes in browser storage only if a clear “demo data on this device” indicator is present.
- Capture order weight, volume, promised dates, intermediate stops, budget, and dispatcher notes.
- Keep a file copy in browser IndexedDB for local document previews/downloads; make its device-only scope explicit.
- Match demo trucks by body type and declared sample payload capacity when cargo weight is provided.

**Exit:** a user can complete the dispatcher workflow in a demo and understands that data is local and non-shared.

### Stage 2 — Validate the workflow

- Walk through real dispatcher tasks with a small number of logistics operators.
- Observe order intake, assignment, status updates, border events, and proof-of-delivery collection.
- Track task completion time, missed handoffs, unassigned-order age, and user-reported friction.
- Remove features users do not need; prioritize the top operational exceptions.

**Exit:** the team can identify a narrow repeatable workflow and has evidence of who will use it and why.

### Stage 3 — Secure shared MVP (in progress)

- Select a free-tier backend only after verifying current quotas, backup/export options, and regional availability.
- Add email sign-in, organizations, invitations, and dispatcher/owner roles.
- Add relational tables for organizations, memberships, customers, drivers, vehicles, orders, trips, events, and documents.
- Require an organization ID on every tenant-owned record; enforce access in server handlers and database row-level policies.
- Use migrations, seed data, and a documented local development setup.
- Add server-side validation, audit events, rate limits for sensitive actions, and a data export path.
- Keep file uploads private and use short-lived access links; define deletion and retention rules.

**Exit:** two test organizations cannot read or change each other's records; creating an order, assigning a trip, changing a status, and refreshing preserves the correct shared data.

### Stage 4 — Operational reliability

- Introduce real map tiles through a provider whose usage terms permit the product's traffic; OpenStreetMap data attribution does not mean its public tile servers are an unlimited production CDN.
- Start location as driver-reported check-ins or dispatcher-entered events. Add a GPS provider only with customer consent, device support, and an affordable commercial arrangement.
- Model stale location, route deviation, and ETA confidence explicitly.
- Add notification preferences, deduplication, delivery status, and quiet hours.
- Add exportable operational reports before complex financial accounting.

**Exit:** a dispatcher can distinguish current, delayed, stale, and estimated information and can recover from failed updates.

### Stage 5 — Driver workflow and integrations

- Offer Telegram as an optional channel after validating driver identity, consent, language, and phone-number handling.
- Let drivers accept/reject trips and report milestones; make actions idempotent and retain who submitted them.
- Add document capture and proof of delivery with human review.
- Integrate accounting/1C or customer systems only around workflows confirmed by pilot companies; support CSV import/export first.

**Exit:** driver updates reliably reach the correct trip, including duplicate messages, offline periods, and mistaken trip assignments.

### Stage 6 — Paid-scale readiness and international rollout

- Measure infrastructure cost per active company and establish a sustainable pricing model before exceeding free-tier limits.
- Add company-level locale, time zone, currency, units, address formats, and route/legal configuration.
- Add Uzbek, Kazakh, and English translations with review by native speakers.
- Review regional privacy, transport, tax, document, and data-residency requirements before entering each market.
- Add observability, backups, restore drills, incident response, support processes, and service objectives.

**Exit:** each market launch has a tested language, data-handling, operational-support, and cost plan.

### Stage 7 — Decision support and AI

- Begin with explainable rules: missing document, overdue check-in, maintenance threshold, likely schedule risk.
- Show inputs, confidence, and reasons for each recommendation; allow dismiss/feedback and keep an audit trail.
- Add natural-language search only over records the current user is permitted to access.
- Never let AI silently assign drivers, alter prices, or send external messages. Require confirmation and log the final action.

**Exit:** recommendations save dispatcher time in measured trials and do not reduce operator control or data boundaries.

## Suggested first production data model

- `organizations`, `organization_memberships`
- `customers`, `drivers`, `vehicles`
- `orders` for customer requests and cargo requirements
- `trips` for the execution/assignment of an order; keep order and trip separate
- `trip_events` as the append-only operational timeline
- `locations` with source, observed time, accuracy, and optional expiry
- `documents` with private storage key, type, uploader, verification state, and retention metadata
- `notifications` with recipient, channel, delivery state, and deduplication key
- `maintenance_records` and `audit_events`

Every organization-owned table needs `organization_id`, timestamps, and server/database access rules. Money should use a currency code and integer minor units; weight and distance need explicit units. Time values should be stored in UTC and displayed in the organization's configured time zone.

## Current implementation boundary

Without `.env.local`, the dashboard uses synthetic examples, local browser storage, and local IndexedDB file storage. It is a demo and must not hold real customer or driver information.

With a Supabase project configured and the included migration applied, Auth, company setup, tenant-scoped RLS, company orders/resources, order creation, assignment, trip status changes, database events/notifications, cost estimate persistence, and private document storage are wired to PostgreSQL/Storage. The hosted database path has not been exercised against a user's Supabase project in this repository because project credentials are not included. The local SQL stack was not run in Docker. Before real pilot data, apply the migration to a test project and verify two separate companies cannot see one another's records.

The map is still an interactive schematic, not a basemap: city-to-city lines do not represent geographic routes and do not show GPS. The route-cost screen uses a public OSRM demonstration endpoint for road distance, not truck restrictions, traffic, border waiting, or production service guarantees; fuel and carrier/toll prices are entered by a user. Driver-facing access, team invitations, editing/deleting existing orders/resources, event actor display, exports, notification delivery channels, backups, and production observability remain future work.

## Free-first constraint

Local development and the prototype use free tools. Hosting, database, map, email, messaging, file storage, and AI providers can change free-tier quotas or terms. Before any external service is wired into production, check its current plan and likely usage against pilot needs. The product must remain usable without AI, paid maps, or a driver app.
