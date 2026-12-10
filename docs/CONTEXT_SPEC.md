# Brand Analytics — Build Context Spec v2 (Supabase + ClickHouse + Redis + Antigravity)

Keep this file in the repo at `/docs/CONTEXT_SPEC.md`. Tell the agent to read it at the start of every task.

This file is the single source of truth for backend behaviour. The attached Stitch HTML files are the source of truth for visuals and layout. If the two ever disagree, backend behaviour follows this file and visuals follow the HTML.

## 1. Product in one paragraph

A multi-tenant, white-label affiliate / CPA tracker and offer router. An **operator** (e.g. HadiCPA) adds **networks** (upstream advertisers), **domains** (tracking hosts), **offers**, and **publishers**. Publishers send traffic to tracking links. Every click is logged, redirected by device, and every conversion arrives by **postback** from the network. Reports roll up clicks, conversions, revenue, payout and profit. A **platform owner** rents the software to many operators and bills them. Vertical: US insurance and lead-gen.

## 2. Three portals, four account levels

| Portal | Who logs in | Route prefix | Stitch screens |
|---|---|---|---|
| Platform admin | Platform owner | `/platform/*` | platform_admin_operators, platform_admin_operator_detail, platform_admin_plans, platform_admin_invoices |
| Operator panel | owner / manager / finance (staff of one operator) | `/app/*` | overview, offers, create_offer, networks, domains, publishers, add_publisher_drawer, publisher_profile, clicks_log, conversion_review_queue, reports, finance, notifications, automations, settings |
| Publisher portal | publisher, sub-publisher | `/partner/*` | publisher_portal_home, publisher_portal_offers, publisher_portal_reports, publisher_portal_payments |
| Public | anyone | `/login`, `/apply` | login (with 2FA step), publisher_signup (with "awaiting approval" state) |

`ui_states_overlays` is a component kit: empty states, skeleton loaders, error toast with undo, command palette (Ctrl K), confirm dialogs. Turn these into shared components, not a page.

### Roles and permissions

- `platform_owner`: everything under `/platform`, can log in as any operator (audit entry).
- `owner`: everything in the operator panel incl. billing, team, API keys.
- `manager`: offers, publishers, reports, notifications, traffic. No finance, no settings > API keys/team.
- `finance`: conversions review, finance module, read-only reports.
- `publisher`: own data only. Can add sub-publishers only if `canAddSubPublishers = true`.
- `sub_publisher`: own data only, read-only (stats only; no `/partner/payments`—conversions credit the parent publisher's ledger balance).

Enforce permissions on the server for every endpoint. Hiding a button in the UI is never enough.

## 3. Global rules (apply to every phase)

1. **Multi-tenancy from day one.** Every row except platform-level ones carries `account_id` (the operator id). In Postgres, Row Level Security is ON for every tenant table with policies based on the JWT `account_id` claim, and the API also filters explicitly (defence in depth). In ClickHouse, `account_id` is the first column of every `ORDER BY` key and every query helper requires it. `account_id` always comes from the verified session, never from the request body.
2. **Opaque ids.** No sequential public ids. Use random ids (nanoid, 12+ chars) for anything that appears in a URL. Human display codes like `PUB-204`, `OFR-1042`, `NET-101`, `TEN-104` are separate `displayCode` fields generated per account.
3. **Time.** Store UTC (Postgres `timestamptz`, ClickHouse `DateTime64(3,'UTC')`). Show in the viewer's timezone (header picker). An offer's schedule (weekdays) is evaluated in the **offer's own timezone**.
4. **Money.** Integer minor units + ISO currency code. Revenue and payout are separate fields. Currency is per account (default USD). Never use floats for money.
5. **Idempotency.** A postback for a click id can create at most one conversion unless the network has `allowDuplicateConversions = true`.
6. **Audit log.** Write an entry for every change to offers, payouts, roles, domains, API keys, login-as. Fields: `accountId, actorId, actorRole, action, entityType, entityId, before, after, ip, at`.
7. **No fake data in screens.** All numbers, rows, names and chart points come from API calls. Seed data lives only in a seed script that can be run and reset.
8. **Every list endpoint** supports server-side pagination (`page`, `pageSize` or cursor), `q` search, `sort`, and filters. Never load all 973 offers into the browser.
9. **Header date range + timezone** drives every analytics page via one shared state (`range`, `tz`) passed to the API as `from`, `to`, `tz`.
10. **Out of scope:** AffPower / AffBrowser, FraudNova promo, "Affpower" publisher type. Do not build them.

## 4. Data model

### Storage split (the key architecture decision)

| Plane | Store | Holds | Why |
|---|---|---|---|
| Control plane | **Supabase Postgres** (+ Supabase Auth, Storage) | accounts, users, publishers, networks, domains, offers, assignments, **conversions (current state)**, ledger, payouts, invoices, notifications, automation rules, settings, audit log, API keys, webhooks, saved reports | Transactions, row updates, constraints, RLS |
| Data plane | **ClickHouse** | `click_events`, `conversion_events` (append-only status history), rollup tables via materialized views | Millions of inserts/sec, millisecond aggregations, real-time dashboards and fraud queries |
| Hot path | **Redis** (Upstash or self-hosted) | offer/publisher/domain rule cache, click-context cache for postback lookup (TTL), rate-limit and flood counters, cap counters, event stream (Redis Streams), pub/sub for live feed | Tracker must redirect in milliseconds without touching Postgres |

Rules for the split:
- Postgres is the source of truth for anything that is edited by humans or moves money. ClickHouse is the source of truth for raw events and every analytics number.
- A conversion's *current* state (pending/approved/rejected/reversed) lives in Postgres `conversions`. Every state change also appends a row to ClickHouse `conversion_events` (with a `version` column) so reports can count by status at any point in time. Never `UPDATE` in ClickHouse; use `ReplacingMergeTree(version)` or append and aggregate.
- Panel list pages for operational objects (offers, publishers, networks, domains) read Postgres; metric columns on those pages (clicks, conversions, EPC…) are joined in the API from ClickHouse rollups, batched per page of ids.
- The tracker never calls Supabase on the hot path. It reads Redis; on cache miss it loads from Postgres once and caches.

Names below are logical. Postgres tables use `snake_case`; ClickHouse schemas are in section 4b. All Postgres tables have `id (uuid)`, `account_id`, `created_at`, `updated_at` unless noted. Field names are written in camelCase for readability; map to snake_case columns. Collections below that say "ClickHouse" are not Postgres tables.

**accounts** (operators): `name, displayCode, status (trial|active|suspended), planId, brandName, logoUrl, accentColor, currency, defaultTimezone, defaultHoldDays, customLoginDomain, twoFactorRequiredRoles[]`

**plans** (platform-level): `name, priceMinor, currency, monthlyClickQuota, domainLimit (null = unlimited), publisherLimit, aiAssistant (none|included|priority)`

**users**: `accountId (null for platform_owner), email, name, role, status (active|pending|paused|rejected), passwordHash or auth uid, totpSecret?, totpEnabled, lastActiveAt, publisherId? `

**sessions**: `userId, ip, browser, device, os, lastActivityAt, revokedAt`

**publishers**: `accountId, userId, displayCode, name, company, email, type (publisher|sub_publisher), parentPublisherId?, defaultDomainId?, status (pending|active|paused), canAddSubPublishers, tier, tags[], notes, defaultPostbackUrl, payoutMethod{type,details}, minPayoutMinor, payoutCycle (net7|net15|weekly|manual), assignedOfferIds[] (or an assignments collection), lastActiveAt`

**publisherApplications**: `name, company, email, website, trafficSources[], estimatedMonthlyClicks, status (pending|approved|rejected), applicationCode, reviewedBy, reviewedAt`

**networks**: `displayCode, name, softwareType (Custom, Everflow, HasOffers, Offer18, Trackmin, Cake, Maxbounty, Peerfly, HitPath…), allowDuplicateConversions, payoutType (CPA|CPL|RevShare), defaultCurrency, holdDays, status (active|paused), lastConversionAt, postbackTemplateId`

**postbackTemplates**: `softwareType, urlPattern, macroMap` (maps the network's macros to `{click_id}`, `{payout}`, `{status}`, `{txn_id}`). Launch with `Custom` plus the types the operator actually uses.

**domains**: `name, status (active|pending_dns|failing|disabled), dnsVerifiedAt, sslStatus (valid|awaiting|renewal_failed), expiresAt, lastCheckAt, offerCount (derived)`

**offers**: `displayCode, name, status (active|paused|expired|capped|archived), networkId, domainId, tags[], vertical, countries[], states[], devices[] (pc|android|ios|tablet), os[], browsers[], defaultUrl, deviceUrls{pc?,android?,ios?,tablet?}, overridePerDevice(bool), landingPages[] ({url, weight}), revenueMinor, payoutMinor, perCountryPayouts[], currency, timezone, days[] (mon..sun), expiresAt, filters{proxyCheck, httpsOnly, allowSnapchatBrowser, uniqueClick}, referrer (direct|facebook|google|youtube), caps{daily,weekly,monthly,total} (0 = unlimited), fallbackUrl, accessMode (open|approval_required), description, archivedAt`

**offerAssignments**: `offerId, publisherId, status (approved|requested|rejected), payoutOverrideMinor?`

**clicks (ClickHouse `click_events`, not Postgres)**: `clickId (public, opaque), accountId, offerId, publisherId, subPublisherId?, networkId, domainId, ip, country, state, device, os, browser, userAgent, referrer, sub1..sub5, fraudScore, fraudReasons[], status (valid|blocked|converted), destinationUrl, at`

**conversions**: `clickId, offerId, publisherId, subPublisherId?, networkId, status (pending|approved|rejected|reversed), reasonCode, revenueMinor, payoutMinor, currency, txnId, ip, device, state, ctitSeconds, holdUntil, reviewedBy, reviewedAt, forwardedToPublisher{status,httpCode,at}, at`

**fraudRules / allowlists / blocklists**: rule `type (proxy|datacenter_ip|bot_ua|click_flood|geo_mismatch|duplicate_ip|short_ctit), weight, action (flag|hold|block)`, thresholds per account.

**ledgerEntries** (append-only): `publisherId, type (conversion_payout|adjustment|payout|reversal), amountMinor (signed), currency, refType, refId, at`. Publisher balance = sum of ledger. Never store balance as a mutable number only.

**payoutRequests**: `publisherId, amountMinor, method, status (requested|approved|paid|rejected), batchId, reference`
**payoutBatches**: `createdBy, status, totalMinor, csvUrl`
**invoices** (two kinds): `kind (operator_to_owner | operator_to_advertiser)`, `number (INV-2026-1204), period, amountMinor, status (draft|open|paid|overdue), dueAt, paidAt`
**payments**: `invoiceId?, direction (received|sent), method, reference, amountMinor, status, at`

**notifications**: `heading, body, audience{type: all|tier|inactive_days|selected, ids}, channels[] (in_app|email|telegram), template, scheduledAt?, sentAt, deliveries(count), reads(count)`
**notificationReceipts**: `notificationId, publisherId, readAt`

**automationRules**: `name, trigger{type: offer_expiring|cap_reached|clicks_no_conversions|proxy_traffic|unchecked_conversion, params}, action{type: alert|pause_offer|use_fallback|block_click|auto_approve}, requireConfirm, status, lastRanAt`
**automationRuns**: `ruleId, summary, affectedIds[], at`

**savedReports**: `name, config{groupBy[≤3], metrics[], filters, range}, schedule?{cron, emails[], format}`
**apiKeys**: `name, prefix, hash, scopes, lastUsedAt, revokedAt`
**webhooks**: `url, events[], secret, status`
### 4b. ClickHouse schema (design, agent writes the real DDL as versioned migrations in `/db/clickhouse`)

- `click_events` — `MergeTree`, `PARTITION BY toYYYYMM(at)`, `ORDER BY (account_id, offer_id, toDate(at), publisher_id, click_id)`. Columns: account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, domain_id, at, ip (IPv6 type), country (LowCardinality), state, device, os, browser, referrer, sub1..sub5, fraud_score (Float32), fraud_reasons (Array(LowCardinality(String))), status (Enum8: valid, blocked, converted), destination_host. Skip index on `click_id` (bloom filter) for postback fallback lookup. TTL on raw rows (default 13 months, configurable per plan) with rollups kept longer.
- `conversion_events` — `ReplacingMergeTree(version)`, `ORDER BY (account_id, offer_id, toDate(at), conversion_id)`. Columns: conversion_id, click_id, ids, status, reason_code, revenue_minor, payout_minor, currency, ctit_seconds, fraud_score, version, at.
- Rollups as **materialized views** into `AggregatingMergeTree` / `SummingMergeTree`: `stats_hourly` and `stats_daily` keyed by `(account_id, bucket, offer_id, publisher_id, network_id, country, device, os)` holding clicks, unique_clicks (uniqState of ip+ua hash), blocked_clicks, conversions by status, revenue_minor, payout_minor. Reports and the overview read the rollups; raw tables are only for the click log, drill-downs and fraud queries.
- Timezone handling: hourly buckets stored in UTC; daily views in the viewer's timezone are computed by re-bucketing hourly rows (`toStartOfDay(bucket, tz)`), never from UTC-day rollups.
- Insert path: tracker → Redis Stream → ingest worker → batched `INSERT` (or ClickHouse `async_insert=1`) every ≤1 s or 10k rows. Never one insert per click.

## 5. Tracking engine behaviour (must match the old product)

**Click URL:** `https://<offer domain>/go-go?o=<offerPublicId>&p=<publisherPublicId>[&sp=<subPublisherPublicId>][&sub1..sub5=...]`

**Click flow** (target: redirect in well under 100 ms, no panel dependency):
1. Resolve offer, publisher, domain from cache. Unknown or inactive → friendly fallback/404, no crash.
2. Check: offer `status = active`, not past `expiresAt`, today is in `days[]` in the offer's timezone, publisher assigned and `active`, account not suspended, https rule, Snapchat-browser rule, country/state/device targeting.
3. Parse device from user agent → `pc|android|ios|tablet`.
4. Caps: if daily/weekly/monthly/total cap reached → redirect to `fallbackUrl` (or stop), mark offer `capped`.
5. Fraud: run enabled rules → `fraudScore` 0–1. Apply action (flag, hold, block). Proxy check obeys the offer toggle. Allow/block lists apply first.
6. Unique-click: if on, dedupe by ip+ua+offer within the window.
7. **Referrer rule:** if offer referrer ≠ direct and publisher is not on the account's referral-exclusion list, serve a lightweight intermediate bounce page (Facebook/Google/YouTube) before forwarding to the offer destination (never a bare 302 to an external homepage). Show this in plain words in the UI.
8. Generate `clickId`, write click event, increment rollups, append `{aff_click_id}`-style macro to the destination URL according to the network's software template, choose destination (device URL → default; weighted rotation if several landing pages), `302`.

**Postback URL:** `https://<offer domain>/postback?c={aff_click_id}[&payout=..&status=..&txn=..]`
1. Find click by `c`. Unknown → 404 logged.
2. Idempotent: if a conversion already exists for this click and the network has `allowDuplicateConversions = false`, ignore and log "duplicate".
3. Create conversion: `pending`, set `holdUntil = now + holdDays`, copy revenue/payout from the offer (publisher override → per-country → offer default) unless the network sent a payout.
4. Fraud/CTIT checks (short CTIT < 15 s, duplicate IP, proxy) set reason codes and may put it in the review queue.
5. Forward to the publisher's postback URL (macros: `{click_id} {payout} {offer_id} {sub1}..{sub5} {status}`), record result.
6. Write ledger entry only when status becomes `approved`; reverse it if later `reversed`.

The tracker is its **own deployable service** (`/services/tracker`), with no dependency on session auth or Supabase on the hot path, so the panel can be slow or down without affecting clicks. It reads offer/publisher/domain rules from Redis (with a small in-process LRU in front), invalidated by a version stamp when the panel edits an offer. Cap counters and flood counters live in Redis (atomic `INCR` with expiry). The click context needed to resolve a postback (offer, publisher, ip, device, payout inputs) is stored in Redis for 30 days by default; on a miss the postback handler falls back to a ClickHouse lookup by `click_id`.

## 6. REST API contract (operator + partner + platform)

All under `/api/v1`, JSON, cookie session or Bearer API key. Errors: `{error:{code,message,fields?}}`. Lists: `{data:[], page, pageSize, total}`.

**Auth:** `POST /auth/login` · `POST /auth/2fa/verify` · `POST /auth/logout` · `POST /auth/forgot` · `POST /auth/accept-invite` · `GET /auth/me` · `GET/DELETE /auth/sessions` · `POST /auth/2fa/enable|disable` · `POST /auth/password`
**Public:** `POST /public/applications`
**Overview:** `GET /overview?from&to&tz` (KPIs + prev-period deltas, trend series, top offers, top publishers, alerts) · `GET /clicks/stream` (SSE)
**Offers:** `GET/POST /offers` · `GET/PATCH/DELETE /offers/:id` · `POST /offers/:id/clone|archive` · `POST /offers/bulk {ids, action}` · `POST /offers/import` (CSV) · `GET /offers/:id/links?publisherId` · `POST /offers/:id/test-click`
**Networks:** `GET/POST /networks` · `PATCH/DELETE /networks/:id` · `GET /networks/:id/postback-template` · `POST /networks/:id/test-postback`
**Domains:** `GET/POST /domains` · `POST /domains/:id/check-dns` · `PATCH/DELETE /domains/:id`
**Publishers:** `GET/POST /publishers` · `GET/PATCH/DELETE /publishers/:id` · `POST /publishers/:id/invite` · `POST /publishers/:id/login-as` · `GET/PUT /publishers/:id/payout-rates` · `GET /publishers/:id/sub-publishers` · `GET /publisher-applications` · `POST /publisher-applications/:id/approve|reject`
**Traffic:** `GET /clicks` · `GET /conversions` · `POST /conversions` (manual add, owner/finance) · `POST /conversions/bulk {ids, action: approve|reject|reverse, reasonCode}` · `GET /conversions/:id/timeline`
**Reports:** `POST /reports/run {groupBy[], metrics[], filters, range, tz, compare}` · `GET/POST/DELETE /reports/saved` · `POST /reports/export {format: csv|xlsx|pdf}` · `POST /reports/schedule`
**Finance:** `GET /finance/summary` · `GET /finance/balances` · `GET/POST /finance/payout-requests` · `POST /finance/payout-batches` · `GET /finance/invoices` · `GET /finance/payments`
**Notifications:** `GET/POST /notifications` · `GET /notifications/:id/stats`
**Automations:** `GET/POST/PATCH/DELETE /automations` · `GET /automations/runs`
**Settings:** `GET/PATCH /settings/brand` · `/settings/team` (CRUD + invite) · `/settings/referrer-exclusions` · `/settings/webhooks` · `/settings/api-keys` · `/settings/ip-allowlist` · `/settings/fraud-rules` · `GET /settings/plan` (read-only operator plan, quota, platform invoices) · `GET /audit-log`
**Partner (publisher portal):** `GET /partner/home` · `GET /partner/offers` · `POST /partner/offers/:id/request-access` · `GET /partner/reports` · `GET /partner/balance` · `PUT /partner/payout-method` · `POST /partner/payout-requests` · `GET/POST /partner/sub-publishers` · `GET /partner/notifications` · `POST /partner/notifications/:id/read`
**Platform:** `GET/POST /platform/operators` · `GET/PATCH /platform/operators/:id` · `POST /platform/operators/:id/suspend|login-as` · `GET/POST/PATCH /platform/plans` · `GET /platform/invoices` · `POST /platform/invoices/:id/mark-paid|remind` · `GET /platform/usage`
**Tracker (no auth, separate module):** `GET /go-go` · `GET|POST /postback` · `GET /healthz`

## 7. Screen → data map (what each Stitch screen must read/write)

| Screen | Reads | Writes / actions |
|---|---|---|
| login | — | login, 2FA verify, forgot password |
| publisher_signup | — | submit application; shows application code + "awaiting approval" |
| overview | KPIs (clicks, conversions, CR, revenue, payout, profit) + prev period, trend chart, top offers/publishers, live feed, alerts | export CSV |
| offers | list + tab counts (Active/Expiring/Capped/Paused), filters, column chooser | enable/pause/archive/delete bulk, inline status switch, row drawer |
| create_offer | networks, domains, publishers (searchable), countries | create/update offer; link preview; test click |
| networks | list + software + last conversion | add/edit/pause; postback health |
| domains | list + DNS/SSL status + offers using it | add, check DNS, disable |
| publishers / add_publisher_drawer | list + balances + online status | add (invite email), pause, login-as |
| publisher_profile | stats, payout overrides, sub-publishers, activity, notes | add/edit overrides, notes, login-as |
| clicks_log | stream + publisher-activity tab | filters; pause stream |
| conversion_review_queue | pending/approved/rejected/reversed + fraud score + timeline | approve/reject/reverse with reason, bulk |
| reports | report run | save view, schedule email, export csv/xlsx/pdf |
| finance | balances, payout requests, invoices, payments received | run payout batch, approve/reject request, mark paid |
| notifications | history + stats | compose + send (templates, segments, channels) |
| automations | rules + run log | create/toggle rules, confirm pending actions |
| settings | brand, team, security, referrer rules, webhooks, API keys, IP allowlist, language/timezone | all saves |
| publisher_portal_home/offers/reports/payments | own data only | copy tracking link, request access, save payout method, request payout |
| platform_admin_* | operators, plans, invoices, usage | create operator, change plan, suspend, mark invoice paid |

## 8. Known mismatches between Stitch designs and PRD (resolved decisions)

- Stitch shows USD and EST; the PRD's old install was PKR/Karachi. **Decision:** currency and timezone are per-account settings with a header picker; default USD / account timezone.
- Old status "Unchecked" → new `pending`.
- Stitch "Pending DNS / Failing" domain states are kept as real states driven by the DNS check, not static labels.
- Stitch shows 14 publishers / 5 networks as sample data. All sample data is replaced by API data.
- Stitch nav has 7 areas; "Traffic" holds Clicks log, Conversion review, and Domains (as sub-tabs or sidebar children). Keep the Stitch sidebar as designed and map the three Traffic pages under it.
- RTL: all spacing uses logical properties; a language switch toggles `dir="rtl"` for Urdu. Ship English strings through an i18n layer from the start.

## 9. Stack and repo layout (decided)

| Layer | Choice |
|---|---|
| Web app | React + TypeScript + Vite, Tailwind (tokens from the design system), React Router, TanStack Query + Table, Recharts, Zod |
| App API | Node + TypeScript, **Fastify** (or NestJS if you prefer structure), REST `/api/v1`, Zod schemas shared via `/packages/shared`. Uses Supabase Postgres (service role on the server only) and ClickHouse |
| Tracker | Separate Node + Fastify service (written so it can be swapped for Go later without changing contracts); Caddy in front for per-domain automatic TLS |
| Control DB + Auth + Storage | **Supabase** (Postgres, Auth with TOTP MFA, Storage for logos/exports). Migrations in `/db/supabase/migrations`, RLS policies in migrations, never edited in the dashboard only |
| Events DB | **ClickHouse** (ClickHouse Cloud, or Docker locally) |
| Cache / queue | **Redis** (Streams for events, pub/sub for the live feed) |
| Workers | `/services/worker`: ingest (Redis → ClickHouse), conversion auto-approval, automations, report schedules, invoices, balance reconciliation |
| Local dev | `docker-compose.yml` with Redis, ClickHouse; Supabase CLI (`supabase start`) for Postgres/Auth/Storage; one `make dev` / `npm run dev` that starts everything and `npm run seed` |
| Hosting (later) | Docker images per service on one VM or Fly.io/Render/Cloud Run (tracker with min instances ≥ 1); Supabase Cloud; ClickHouse Cloud; Upstash or managed Redis |

```
/apps/web            React app
/services/api        panel + partner + platform API
/services/tracker    /go-go, /postback, /healthz
/services/worker     background jobs
/packages/shared     zod schemas, types, constants, money/time helpers
/db/supabase         migrations + seed.sql + rls tests
/db/clickhouse       migrations (DDL, materialized views)
/scripts             seed, simulate, backfill
/docs                CONTEXT_SPEC.md, STATUS.md, API.md, DEPLOY.md
```

Scale note from the PRD: today's biggest offers are ~100k–185k lifetime clicks, so Postgres alone would work at launch. ClickHouse is chosen deliberately so the event store never needs a migration later. Keep all event reads/writes behind `EventStore` and `StatsService` interfaces so tests can run against a fake.
