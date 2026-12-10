# Antigravity Prompt Pack v2 — Brand Analytics
Stitch frontend → real full-stack app on **Supabase (control plane) + ClickHouse (event/data plane) + Redis (hot path)**

## Kaise use karna hai

1. Ek khaali folder banao, `git init` karo, Antigravity mein kholo. Har phase ke liye **alag agent conversation/task** chalao, aur phase khatam hone par `git commit` karo (restore point).
2. Zip ko unzip karke repo mein `/design/stitch/` ke andar rakho (`/design/stitch/overview/code.html`, ...). Antigravity local files seedhe padhta hai, isliye upload-size ki tension nahi. Phir bhi har prompt sirf wahi screens batata hai jo us phase ko chahiye, taaki context na bhare.
3. `01_Context_Spec_v2.md` ko repo mein `/docs/CONTEXT_SPEC.md` naam se rakho (Phase 0 ye step karwata hai).
4. Phase 0 `AGENTS.md` banata hai. Antigravity ise har baar apne aap load karta hai, lekin ek file 24,000 bytes tak hi load hoti hai, isliye usme sirf chhote rules rakhe hain aur bhaari detail `/docs/CONTEXT_SPEC.md` mein hai.
5. Order mein chalo. Har phase ka "Done when" check karo. Antigravity terminal commands chalata hai (docker, migrations, tests); jo destructive ya secret-touching command ho use approve karne se pehle padho.
6. Supabase ke liye **dev project** hi use karo (local `supabase start` best hai). Agar tum Supabase MCP connect karo to production project par kabhi connect mat karna. Secrets sirf `.env.local` mein, commit nahi; service-role key sirf server code mein.

## Stack (decided)

| Layer | Tech |
|---|---|
| Web | React + TS + Vite + Tailwind, TanStack Query/Table, Recharts, Zod |
| API | Node + TS + Fastify (REST `/api/v1`) |
| Tracker | Alag Fastify service (`/go-go`, `/postback`) + Redis cache |
| Control plane | **Supabase**: Postgres + RLS, Auth (TOTP MFA), Storage |
| Data plane | **ClickHouse**: `click_events`, `conversion_events`, materialized-view rollups |
| Queue/cache | **Redis**: Streams, pub/sub, counters |
| Workers | Alag service: ingest, auto-approval, automations, invoices, schedules |

Why: Postgres ko transactions chahiye (paise, ledger, status changes), ClickHouse ko events ki raftaar chahiye (millions of clicks, real-time reports, fraud queries), aur tracker ko Redis chahiye taaki redirect mein database ka intezaar na ho. Detail spec ke section 4, 4b, 9 mein hai.

---

## PHASE 0 — Repo, infra, rules (koi screen nahi)

**Files:** `01_Context_Spec_v2.md`, `brand_analytics_design_system.md`, aur poora `/design/stitch/` folder (sirf repo mein rakho, abhi padhna nahi)

```
You are the lead engineer for "Brand Analytics", a multi-tenant affiliate/CPA tracking platform. The repo contains /design/stitch/<screen>/code.html (Stitch-generated static screens: visual source of truth) and I will add the backend spec and design system. Do this now. DO NOT build any screens.

1. Copy the spec to /docs/CONTEXT_SPEC.md and the design system to /docs/DESIGN_SYSTEM.md (I will paste them into the repo; if they are not there yet, stop and tell me).
2. Create the monorepo (npm workspaces) exactly as in CONTEXT_SPEC section 9: /apps/web, /services/api, /services/tracker, /services/worker, /packages/shared, /db/supabase, /db/clickhouse, /scripts, /docs. TypeScript strict everywhere, ESLint + Prettier, vitest, a root `npm run dev` that starts all services, `npm run test`, `npm run typecheck`.
3. Infra for local dev:
   - docker-compose.yml with Redis and ClickHouse (persistent volumes, healthchecks).
   - Supabase via the Supabase CLI (`supabase init`, `supabase start`). Put migrations in /db/supabase/migrations and seed in /db/supabase/seed.sql.
   - ClickHouse migration runner in /db/clickhouse (numbered .sql files applied in order, tracked in a migrations table) and `npm run db:migrate` that runs both Supabase and ClickHouse migrations.
   - .env.example with every variable (Supabase URL/anon/service keys, JWT secret, ClickHouse URL/user/password, Redis URL, TRACKER_PUBLIC_IP, secrets). Never commit .env.local.
4. Create AGENTS.md at the repo root (must stay under 20,000 bytes; it is auto-loaded every turn) with these rules, and make every later task obey them:
   - Always read /docs/CONTEXT_SPEC.md and /docs/STATUS.md before starting a task. Stitch screens live in /design/stitch/<name>/code.html; "attached <name>" in a prompt means that file.
   - Stack and folder layout as in CONTEXT_SPEC section 9. Postgres = control plane, ClickHouse = events and analytics, Redis = tracker hot path. Never put events in Postgres or editable business state in ClickHouse.
   - Every tenant table has account_id + RLS + a policy test; every ClickHouse query goes through a helper that requires account_id; account_id comes only from the verified session.
   - API is the only thing the browser talks to. The browser never uses the Supabase service key and never queries ClickHouse. Server-side permission checks on every endpoint using one central role-permission map.
   - Money = integer minor units + currency. Time = UTC stored, viewer timezone shown. Public ids are opaque.
   - No hardcoded business data in UI components; sample data only in /scripts and seed files. Every list: skeleton, empty, error states, server-side pagination/search/sort/filter.
   - All SQL is parameterized; dimensions/metrics for report queries come from a whitelist.
   - Logical CSS properties (ms-, me-, ps-, pe-, text-start, text-end) so RTL works; strings go through an i18n helper.
   - After each task: run typecheck + tests, update /docs/STATUS.md and /docs/API.md, and summarise what changed in 10 lines.
   - Never run destructive commands (drop, reset, rm -rf, force push) or touch any remote Supabase/ClickHouse project without asking me first.
5. Create the design tokens (Tailwind config + CSS variables) from /docs/DESIGN_SYSTEM.md: light + dark, fonts, radii, spacing, shadows, motion. Dark mode via a `dark` class.
6. Create /docs/STATUS.md (checklist of every screen and module in CONTEXT_SPEC section 7, all unchecked) and /docs/API.md (empty table: method, path, role, request, response).
7. Prove the plumbing: write `npm run doctor` that checks connectivity to Supabase Postgres, ClickHouse and Redis, applies migrations, and prints a green/red table. Run it and show me the output.
8. Reply with: the folder tree, doctor output, and the 5 riskiest technical decisions you see in this architecture, plus any question you need answered before Phase 1. Keep it short.
```

**Done when:** `npm run doctor` teeno (Postgres, ClickHouse, Redis) par green hai, `AGENTS.md` bana hai, repo structure spec ke section 9 jaisa hai.

---

## PHASE 1 — App shell, routing, theme, shared UI kit (abhi bhi mock-free, sirf skeleton)

**Files:** `ui_states_overlays/code.html`, `overview/code.html`, `login/code.html` + `01_AI_Studio_Context_Spec.md`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md.

Attached Stitch files: ui_states_overlays (component kit), overview (operator shell), login. Rebuild their VISUAL design pixel-faithfully as React components. Do not copy their hardcoded data.

Build:
1. Three layouts with React Router:
   - OperatorLayout (/app/*): 232px collapsible sidebar (64px collapsed), 56px sticky glass top bar with global search (Ctrl K command palette), date-range picker (Today / Last 7 days / Last 30 days / Month to date / Custom), timezone picker, "Tracker online · Nms" indicator (will call /healthz later), LTR/RTL switch, dark-mode toggle, notifications bell, user menu. Sidebar items exactly as in the Stitch overview: Overview, Offers, Publishers, Traffic, Reports, Finance, Settings, with count badges coming from the API later.
   - PartnerLayout (/partner/*): top nav version (Dashboard, Offers, Reports, Payments).
   - PlatformLayout (/platform/*): Owner sidebar (Operators, Plans, Invoices).
   - PublicLayout for /login and /apply.
2. Global state: one `useRange()` store (from, to, tz, preset) persisted in URL query params so links are shareable; one `useTheme()`; one `useDirection()`.
3. Shared components in /apps/web/src/components/ui, extracted from ui_states_overlays and the other attached screens: Button (primary/icon/with-icon), Badge, StatusPill (active/paused/pending/error/info), KpiCard (plain + gradient hero), Card, DataTable (TanStack Table, server-side pagination, sticky header, compact 36px rows, right-aligned tabular numbers, totals row, row selection + bulk action bar, column chooser), Drawer, Modal/ConfirmDialog, Toast with Undo, Tabs (pill), SearchInput, MultiSelect with async search (for offers/publishers; no 973 chips), DateRangePicker, EmptyState, ErrorState, Skeletons (KPI + table row), CommandPalette, CopyField (mono text + copy button), Chart wrappers (line, bar, single hue + grey).
4. An internal route /dev/ui-kit that renders every component in every state, light and dark, LTR and RTL, so I can eyeball it.
5. Login page built from the Stitch login screen, including the 2FA step and the "Apply as a publisher" link, wired only to a placeholder auth service for now (auth comes in Phase 2). Route guard skeleton redirects unauthenticated users to /login.

Constraints: no network calls except the stubbed auth; no fake business data; keep each component under ~250 lines; export a props table comment at the top of each shared component.

When finished, tick Phase 1 in /docs/STATUS.md and list the components you built.
```

**Done when:** `/dev/ui-kit` mein sab components light/dark/RTL mein sahi dikhte hain, sidebar/topbar Stitch jaisa hai.

---

## PHASE 2 — Auth, accounts, roles, publisher signup (backend ka base)

**Files:** `login/code.html`, `publisher_signup/code.html`, `settings/code.html` (sirf Security tab dekhne ke liye) + context spec

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md sections 2, 3, 4 (accounts, users, sessions, publishers, publisherApplications) and 6 (Auth, Public).

Implement real authentication and multi-tenancy:

SERVER
1. Supabase Auth (email+password) is the identity provider. Our `users` table (account_id, role, status, publisher_id) is the authority for tenancy and roles; put `account_id` and `role` into the JWT through a Supabase Auth custom access-token hook (or app_metadata set only by the server). The API verifies the JWT on every request (jose + Supabase JWKS/secret), builds a request context {userId, accountId, role, impersonatedBy?}, and exposes middleware `requireAuth`, `requireRole([...])`. Write a thin data-access layer (/services/api/src/db) so route code can only query through account-scoped helpers (except platform routes).
2. Endpoints from the spec: POST /auth/login, /auth/2fa/verify, /auth/logout, /auth/forgot, /auth/accept-invite, GET /auth/me, GET/DELETE /auth/sessions (list devices with IP/browser/OS, "Logout other devices"), POST /auth/password, POST /auth/2fa/enable and /disable.
3. TOTP two-factor via Supabase Auth MFA (enroll → QR → verify), plus 8 one-time backup codes stored hashed in our own table. Enforcement by role flag in account settings: a session without aal2 cannot call anything except the 2FA endpoints when the role requires it.
4. Rate limiting on auth routes, login-alert audit entry, generic error messages (no user enumeration).
5. Public POST /public/applications for the publisher apply form: validation, honeypot field, creates a pending publisherApplication with an application code like APP-2026-8412, and a pending user is NOT created until approval.
6. Approve/reject endpoints for operators (POST /publisher-applications/:id/approve|reject): approval creates the publisher + user (status pending until invite accepted) and sends an invite link (log the link to the server console and store it in a `mailOutbox` collection for now; real email comes later behind an `EmailProvider` interface).
7. Row Level Security: enable RLS on every tenant table in the migrations, with policies keyed on the JWT `account_id` claim, and `platform_owner` bypass only through explicit policies. The browser never queries Postgres directly (all data goes through our API using the service role on the server), so RLS is defence in depth: write SQL-level tests (pgTAP or plain SQL scripts run in CI) proving that a user of account A cannot select, insert, update or delete rows of account B even with a direct DB connection using their JWT.
8. Seed script (/scripts/seed.ts, idempotent, `npm run seed` and `npm run seed:reset`): 1 platform owner, 2 operator accounts, each with an owner, a manager, a finance user, 3 publishers (one sub-publisher), 1 pending application. Print the login emails and passwords for local use only.

CLIENT
9. Replace the placeholder auth service with the real one: login form, 2FA step, forgot password, invite acceptance page, session-expiry handling (redirect with return URL), role-based route guards, "Log in as" banner that appears when a user is impersonating (with "Exit" button).
10. Publisher signup page from publisher_signup: validation with Zod, submit, then the "Awaiting approval" state showing the application code.
11. Account area (inside Settings > Security, as designed): change password, enable/disable 2FA, active browser sessions list with revoke.

Acceptance tests (write them as scripts or vitest and run them): a manager of account A cannot read or write anything of account B even with a forged id; a publisher cannot call operator endpoints; a pending publisher cannot log in; an expired/revoked session is rejected; 2FA-required roles cannot get a session without a valid code.

Update STATUS.md and API.md.
```

**Done when:** login 3 roles ke saath chalta hai, cross-account access tests pass hote hain, signup→approve→invite flow kaam karta hai.

---

## PHASE 3 — Core CRUD: Networks, Domains, Offers

**Files:** `networks/code.html`, `domains/code.html`, `offers/code.html`, `create_offer/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md (sections 4, 6, 7). Attached Stitch screens: networks, domains, offers, create_offer.

First create the Supabase migrations (with RLS, indexes, updated_at triggers) for accounts-related tables already present plus networks, postback_templates, domains, offers, offer_assignments, publishers needed here, and generate TS types (`supabase gen types`). Then wire these four screens to the real backend, in this order. Keep the Stitch layout exactly; replace every hardcoded value with API data.

1. NETWORKS
   - API: GET/POST /networks, PATCH/DELETE /networks/:id, GET /networks/:id/postback-template, POST /networks/:id/test-postback.
   - Add-network drawer: name, software type (clean list: Custom, Everflow, HasOffers, Cake, Offer18, Trackmin, Maxbounty, Peerfly, HitPath; stored in a postbackTemplates collection so more can be added), allow-duplicates toggle with plain-language help text, payout type, currency, hold days.
   - List shows software, conversion count (from ClickHouse rollups (stats_hourly/stats_daily)), last conversion time, status, "postback health" (green if last conversion < 24h or no offers, amber/red otherwise).
2. DOMAINS
   - API: GET/POST /domains, POST /domains/:id/check-dns, PATCH/DELETE.
   - "Add domain" shows the server IP to point an A record to (read from env TRACKER_IP, shown in a CopyField). "Check DNS" really resolves the A/CNAME with node `dns` and updates status (pending_dns → active / failing). SSL status is stored and displayed; actual certificate issuance is out of scope on Antigravity, so expose an `sslStatus` field that the operator or deployment script updates, and show a clear note in the UI.
   - Only one place to add a domain (remove any duplicate form).
   - Warn before disabling a domain used by active offers (show the count).
3. OFFERS LIST (offers screen)
   - Server-side paginated table with tabs All / Active / Expiring (≤7 days) / Capped / Paused with real counts, filter drawer (network, domain, status, added date presets, country, tags), search, column chooser (persist per user), row selection + bulk bar (enable, pause, archive, delete with confirm + Undo toast), inline status switch, row click opens the side drawer (summary, link preview, postback URL with copy, schedule, caps usage, recent clicks).
   - Revenue, payout, clicks, conversions, CR, EPC columns come from ClickHouse rollups (stats_hourly/stats_daily) for the header date range (the aggregation pipeline arrives in Phase 6; for now return zeros from a `statsService` interface that I will fill in later).
4. CREATE / EDIT OFFER (create_offer screen, one component for both)
   - Sectioned cards with sticky summary + save bar, as designed: Basics, Targeting, Destinations, Money, Schedule, Caps, Traffic filters, Routing/referrer.
   - One default URL with an "Override per device" switch that reveals PC/Android/iOS/Tablet URLs; optional weighted landing pages; fallback URL.
   - Searchable async pickers for publishers (assign) and countries; Select-all-matching option; no chip walls.
   - Plain-language referrer warning: "Clicks go to <referrer> first. Only publishers on the referral exclusion list reach the offer directly."
   - Revenue and payout as separate money fields with per-country payout rows; caps (daily/weekly/monthly/total, 0 = unlimited).
   - Zod validation shared with the server, inline errors, unsaved-changes guard, "Save as draft", "Clone", "Archive".
   - A live "Tracking link preview" (uses the offer's domain and the opaque offer id) and a "Test click" button that calls POST /offers/:id/test-click and shows which destination URL would be chosen for each device.
   - CSV import (POST /offers/import) with a preview step and per-row error report.
5. Every write goes through audit log. Every list uses the shared DataTable and states from Phase 1.
6. Extend the seed: 6 networks, 5 domains in different states, 40 offers across statuses, with assignments.

Acceptance: I can create a network, add a domain and verify DNS, create an offer with caps and per-device URLs, bulk-pause 5 offers, undo it, import a 10-row CSV with 2 bad rows and see the errors. Update STATUS.md and API.md.
```

---

## PHASE 4 — The tracker (click redirect + postback + event pipeline), the heart of the product

**Files:** sirf spec (UI changes chhote hain: offer drawer mein link builder + test postback)

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md sections 3, 4, 4b and 5 carefully. This phase is correctness- and performance-critical backend work.

Build /services/tracker (Fastify, TypeScript) as its own deployable service. It must NOT use panel session auth and must NOT call Supabase on the hot path.

1. RULES CACHE: tracker reads offer + publisher + domain + account rules from Redis keys (`rules:offer:{publicId}` etc.) with a small in-process LRU in front. The API writes/invalidates these keys (and bumps a version stamp) whenever an offer, assignment, domain, network or account status changes. On a cache miss the tracker loads from Postgres once (read-only role) and caches. Unknown/inactive things return a neutral page, never a 500.
2. GET /go-go?o=<offerPublicId>&p=<publisherPublicId>[&sp=..][&sub1..sub5]: implement the full click flow from section 5 in this exact order: resolve → eligibility (status, expiry, weekday in the offer timezone, assignment, account suspended, https rule, Snapchat-browser rule, country/state/device targeting) → device from user agent → caps (Redis atomic counters keyed per day in the offer timezone; total cap seeded from ClickHouse and reconciled by a worker) → fraud rules → unique click → referrer hop → generate click id (`clk_` + nanoid 16) → write click context to Redis (TTL 30 days) → XADD the click event to Redis Stream `events:click` → choose destination (device URL → default; weighted rotation if several landing pages) → append the click id using the network's postback template macro → 302. Nothing in this path awaits a database.
3. INGEST WORKER (/services/worker/ingest): consumer group on `events:click` and `events:conversion`; batch up to 10,000 rows or 1 second; insert into ClickHouse (`click_events`, `conversion_events`) with `async_insert` or batched INSERT; ack only after a successful insert; retry with backoff; after N failures move to a dead-letter stream and raise an alert; at-least-once delivery with dedupe by click_id / (conversion_id, version). After each batch publish a summary to Redis pub/sub `live:{account_id}` for the live click feed.
4. GET|POST /postback?c=<clickId>[&payout=&status=&txn=]: look up click context in Redis, fall back to a ClickHouse lookup by click_id; idempotency enforced in Postgres by a unique constraint (account_id, click_id) when the network does not allow duplicates, inside a transaction; create the `conversions` row (status pending, holdUntil from network/account hold days); payout resolution order: publisher override → per-country → offer default → network-sent payout; append a `conversion_events` event through the stream; write the ledger entry only on approval (later phase) and a reversing entry on reversal; forward to the publisher postback URL with macro replacement ({click_id} {payout} {offer_id} {sub1}..{sub5} {status}), 5 s timeout, retries with backoff using a Redis delayed queue, result stored on the conversion. Forwarding must block private IP ranges and metadata endpoints (SSRF).
5. FRAUD ENGINE v1 as /packages/fraud: rules proxy/datacenter IP (pluggable `IpIntel` interface; ship a stub using configurable CIDR lists), bot user-agent patterns, click flood (Redis counters per ip/minute), geo mismatch vs offer countries, duplicate IP, short click-to-install time (<15 s) at conversion time. Weighted score 0–1, per-account thresholds flag/hold/block, allow/block lists. Configurable through /settings/fraud-rules (UI in Phase 11).
6. GET /healthz: {ok, redisLatencyMs, streamLag, clickhouseInsertLagMs, version}; the panel's "Tracker online · Nms" indicator uses it.
7. SIMULATOR + LOAD TEST: `npm run simulate` (realistic mix of devices, countries, publishers, duplicates, proxies, postbacks) and `npm run simulate -- --rps 500 --duration 60` that prints redirect latency p50/p95/p99, then waits for the stream to drain and verifies that clicks sent == rows in ClickHouse (no loss, no duplicates). Report the max sustained RPS you reach on this machine.
8. TESTS: weekday/timezone boundary, expiry, each cap type, referrer hop and exclusion list, duplicate postback with duplicates on and off, publisher postback forwarding to a failing endpoint, unknown click id, ingest worker crash and restart mid-batch (no loss), ClickHouse down (clicks still redirect, events retained in the stream), Redis cold cache.
9. Panel additions: in the offer drawer add a "Link builder" (publisher dropdown + sub1–sub5 → final tracking URL, CopyField) and a "Send test postback" button.

Acceptance: simulator results above, all tests green, and `npm run doctor` still green. Update STATUS.md and API.md. End with an honest list of what must change before production traffic (Redis persistence/HA, multiple tracker nodes behind a load balancer, ClickHouse replication/backups, TLS issuance per domain via Caddy, IP-intel provider).
```

---

## PHASE 5 — Traffic: Clicks log + Conversion review queue

**Files:** `clicks_log/code.html`, `conversion_review_queue/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: clicks_log and conversion_review_queue.

1. CLICKS LOG
   - GET /clicks (reads ClickHouse `click_events`; filters: status, publisher, offer, network, country, device, fraud range, sub ids, click id, ip, range) with cursor pagination.
   - "Streaming" mode: GET /clicks/stream as Server-Sent Events scoped to accountId, fed by the Redis pub/sub `live:{account_id}` channel that the ingest worker publishes to, with a pulsing live dot, pause/resume, max 200 rows in memory, auto-reconnect. Falls back to 5-second polling if SSE fails.
   - "Publisher activity" tab: publishers with last activity and Online/Offline derived from lastActiveAt (online if < 5 min).
   - Row click opens a drawer with the full click record, fraud reasons, destination URL, and the linked conversion if any.
2. CONVERSION REVIEW QUEUE
   - GET /conversions with status tabs and counts (All, Pending, Approved, Rejected, Reversed), fraud-score filter (High 70+, Medium 30–69, Low <30), publisher filter.
   - Click-to-conversion timeline in the drawer: click time → postback time → CTIT, IP match, device match, fraud reasons, payout/revenue.
   - Bulk approve/reject/reverse with required reason codes (Proxy/VPN detected, Duplicate IP/Lead, Short CTIT, Network reversal, Other) via POST /conversions/bulk. Server validates the state machine: pending→approved|rejected, approved→reversed, nothing else.
   - Approval writes the ledger entry; reversal writes the negative entry; both write the audit log and append a conversion_events row to ClickHouse so rollups update. Status changes happen in Postgres inside one transaction.
   - Auto-approval: conversions with score < threshold and hold elapsed move to approved by a worker (runs every minute, idempotent).
3. Permissions: manager and finance can review; publisher cannot.
4. Keyboard shortcuts in the queue: J/K to move, A to approve, R to reject.

Acceptance: after running `npm run simulate`, I can watch clicks arrive live, open one, find its conversion, bulk-approve 10, reverse one, and see the publisher balance change in the DB. Update STATUS.md and API.md.
```

---

## PHASE 6 — Overview dashboard + Report builder (aggregation)

**Files:** `overview/code.html`, `reports/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: overview and reports screens.

1. AGGREGATION LAYER (do this first)
   - Implement the ClickHouse rollups from CONTEXT_SPEC 4b: `stats_hourly` and `stats_daily` as materialized views into AggregatingMergeTree/SummingMergeTree fed by `click_events` and `conversion_events`, with unique clicks as `uniqState`. Put DDL in /db/clickhouse migrations.
   - `StatsService.query({groupBy[], metrics[], filters, from, to, tz, compare})`: builds parameterized ClickHouse SQL from WHITELISTED dimensions/metrics only (never string-concat user input), always filters by account_id, re-buckets hourly rows into days in the viewer's timezone, computes derived metrics (CR, EPC, profit, margin) in SQL/code, and returns previous-period values with % deltas.
   - Replace the zero-returning stub from Phase 3: offers/publishers/networks list pages now get their metric columns by one batched StatsService call per page of ids.
   - `npm run backfill-stats` (rebuild rollups from raw tables with INSERT … SELECT) and a daily consistency worker that compares Postgres `conversions` counts against ClickHouse `conversion_events` for yesterday and logs drift.
2. OVERVIEW (overview screen)
   - GET /overview: 6 KPI cards (Clicks, Conversions, Conv. rate, Revenue, Payout, Profit with margin) each with previous-period value and delta arrow; performance trend chart with metric toggles and hourly/daily switch; top offers and top publishers tables; live click feed (reuse the SSE from Phase 5); alerts panel (offers expiring ≤3 days, domains failing/expiring, fraud spike vs 7-day average, postback failures).
   - Export CSV button works. All values change with the header range/timezone. Skeletons while loading, error state with retry.
3. REPORT BUILDER (reports screen)
   - Group by up to 3 dimensions (date, offer, network, publisher, country, state, device, OS, sub1–sub5), choose metrics, filters, previous-period comparison, preset chips (Offer × Publisher, Daily Margin, Network Breakdown, Mobile vs Desktop) that fill the controls, sortable columns, pinned totals row, row sparkline where the grouping includes date, drill-down by clicking a row (adds a filter and a group).
   - Saved views (POST/GET/DELETE /reports/saved) shown as tabs.
   - Export: CSV and XLSX and PDF generated server-side (`exceljs`, a PDF library) from the same query; large exports stream.
   - Schedule email: save a schedule (daily/weekly/monthly + recipients + format); a worker sends through the EmailProvider interface (outbox collection for now).
4. Performance: seed script `npm run seed:events -- --rows 50000000` generating synthetic click/conversion events across 3 accounts; then report timings of Overview and the 5 most expensive report shapes. Target: Overview < 300 ms and report builder < 1 s p95 on rollups. If a query is slow, fix it with the right ORDER BY, projection, or an extra rollup and explain why. Add response caching (30–60 s, keyed by account + params) for Overview and reports in Redis. Add pagination to report results.
```

---

## PHASE 7 — Publishers module + Publisher profile

**Files:** `publishers/code.html`, `add_publisher_drawer/code.html`, `publisher_profile/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: publishers, add_publisher_drawer, publisher_profile.

1. PUBLISHERS LIST: tabs All/Active/Pending/Paused with counts, type filter (Publisher / Sub-publisher), columns Name, Type, Status, Clicks, Conversions, Balance (from the ledger), Last active (Online now if < 5 min). Row actions: Log in as, pause/activate, delete (soft), more menu.
2. ADD PUBLISHER DRAWER: email, account type (direct publisher / nested under a parent → searchable parent picker), "Send invite email" (one-time link; no admin-typed password), assigned offers via the async multi-select with "Assign all active offers" option, default postback URL with macro insert chips ({click_id} {payout} {offer_id} {sub1}...), notes, tags. Validates duplicates by email within the account.
3. APPLICATIONS: a "Applications" tab/badge for pending self-signups with approve/reject (uses Phase 2 endpoints) and a reject reason.
4. PUBLISHER PROFILE: header stats (7-day clicks, conversions, CR) from statsService; tabs Payout rates (per-offer overrides table with default, custom, net margin, add/edit/remove override — PUT /publishers/:id/payout-rates, audit-logged), Sub-publishers, Activity (recent clicks/conversions and login history), Notes. "Log in as" creates an impersonation session with a mandatory audit entry and a visible banner; the operator can exit back.
5. Plan limits: creating a publisher past the plan's publisherLimit is blocked with a clear message (limit comes from the account's plan).
6. Sub-publisher model: a publisher with canAddSubPublishers can create sub-publishers from the partner portal (Phase 9); the operator sees them nested under the parent.

Acceptance: invite flow works end-to-end, payout override changes the payout on the next simulated conversion, impersonation is audited, the plan limit blocks the 26th publisher on the Starter plan. Update STATUS.md and API.md.
```

---

## PHASE 8 — Finance (publisher payouts + operator billing)

**Files:** `finance/code.html`, `publisher_portal_payments/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md (ledger, payoutRequests, payoutBatches, invoices, payments). Attached: finance and publisher_portal_payments.

OPERATOR FINANCE (finance screen)
1. Summary cards (Total owed to publishers + next due date, Paid this month with % vs last month, Received this month) from the ledger and payments.
2. Tabs: Balances (available vs pending-hold per publisher, method, cycle), Payout requests (approve/reject, with reason), Invoices (operator → advertiser/network invoices: create, send, mark paid), Payments received.
3. "Run payout batch": select publishers whose available balance ≥ their minimum, preview totals, confirm → creates a payoutBatch, a payout ledger entry per publisher (negative), status `paid` after the operator confirms they sent the money, and a downloadable CSV (bank/ACH/PayPal/USDT columns).
4. Adjustments: manual +/- ledger entries with a mandatory reason, audit-logged.
5. Ledger lives in Postgres and is append-only: revoke UPDATE/DELETE on the table and add a trigger that rejects them; every money movement runs in one transaction with row locks on the publisher balance row (SELECT … FOR UPDATE) so concurrent approvals/payouts cannot overspend. Add a reconciliation job that recomputes each publisher balance from the ledger and flags mismatches. Balance = approved conversion payouts − payouts + adjustments; "pending" = conversions inside the hold window.
6. Permissions: finance and owner only; managers see no Finance menu.

PUBLISHER PAYMENTS (partner portal)
7. Available / Pending review / Total paid cards from /partner/balance, payout method form (ACH, Wire, PayPal, USDT TRC-20) with validation per method, minimum-payout threshold, "Request payout" (blocked below threshold or without a method), payout history table. Sensitive payout details are encrypted at rest (AES-GCM with a server secret) and masked in the UI (••••8824).

Acceptance: simulate → approve conversions → balance rises → publisher requests payout → operator runs batch → balance drops, CSV downloads, ledger sums reconcile. Update STATUS.md and API.md.
```

---

## PHASE 9 — Publisher portal (partner side)

**Files:** `publisher_portal_home/code.html`, `publisher_portal_offers/code.html`, `publisher_portal_reports/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: publisher_portal_home, publisher_portal_offers, publisher_portal_reports. (Payments was done in Phase 8.)

Wire the whole /partner area. A publisher sees ONLY their own data; a sub-publisher sees only their own and cannot manage anything. Enforce on the server.

1. HOME: earnings cards (Today, This month, Pending, Paid) from the ledger/stats, clicks+conversions chart with 7/14/30-day toggle, recommended offers (approved, high EPC, matching their top countries/devices), copied-link toast.
2. OFFERS: searchable/filterable catalogue (vertical, access: Approved / Requires approval, country). Cards show payout the publisher would earn (their override if any), caps, countries, devices, description. "Get link" opens a link builder: choose sub1–sub5, preview the final URL with opaque ids, Copy button. "Request access" for approval-required offers creates an offerAssignment with status `requested`; the operator approves in the Offers drawer (add that approval UI to the operator side too).
3. REPORTS: daily table + chart (clicks, conversions, CR, EPC, earnings) with presets, group-by (date/offer/country/sub1) and CSV export. Publishers never see revenue, network names, or other publishers' data — strip those fields on the server, not in the UI.
4. SUB-PUBLISHERS (only if canAddSubPublishers): add/manage sub-publishers (name, email → invite link), see their stats.
5. NOTIFICATIONS: bell with unread count, list, mark as read (writes notificationReceipts).
6. Mobile-first checks: home, offers, and reports must be usable at 390px width.

Acceptance: log in as a seeded publisher, copy a link, hit it with curl, see the click in the portal reports within seconds, and verify with a test that the publisher API responses never contain revenue/network fields. Update STATUS.md and API.md.
```

---

## PHASE 10 — Notifications + Automations (background workers)

**Files:** `notifications/code.html`, `automations/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: notifications and automations.

1. NOTIFICATIONS (operator): compose with templates (New high-payout offer, Cap warning 90%, Payout batch processed, Re-engagement 14d inactive, Blank), audience segments (All, Tier, Inactive 14+ days, Selected publishers → async picker), channels (In-app, Email, Telegram) with per-channel preview, schedule send, history table with delivered/read counts. Delivery goes through interfaces: InAppProvider (writes receipts), EmailProvider (outbox now, SMTP/Resend adapter stub), TelegramProvider (Bot API adapter; bot token in Settings > Integrations, stored encrypted).
2. AUTOMATIONS: rules list with active toggles, last ran, counters, "New rule" builder (When → Then) with the five starter triggers/actions from the spec, "require one-click confirm" option, activity log tab.
3. WORKER (/services/worker/src/automation.ts): runs every minute inside the worker service (node-cron with a Redis lock so two worker instances never double-run), account by account, idempotent, with a per-rule run lock. Implement all five starter rules for real:
   - offer expiring in N days → alert
   - daily/total cap reached → switch to fallback (already enforced in the tracker, here we log + alert)
   - ≥N clicks and 0 conversions in window → alert / pause offer
   - proxy or flood traffic → add IP/range to blocklist
   - auto-approve pending conversions that pass thresholds
   Actions that pause or block create a "pending confirmation" item when requireConfirm is on; the confirm UI is a banner + list in the Automations page.
4. Every run writes an automationRun with a human-readable summary ("Paused 2 offers: OFR-1042, OFR-1051") and an in-app alert on Overview.
5. Unit-test each rule with fixtures, including "does nothing when conditions are not met" and "running twice does not double-act".

Update STATUS.md and API.md. Tell me how to deploy and monitor the worker service.
```

---

## PHASE 11 — Settings, security, API keys, webhooks

**Files:** `settings/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: settings.

Wire every tab of Settings (left sub-nav: Account & team, Security, Referrer rules, Webhooks, API keys, IP allowlist, Language & timezone, plus Brand section) to the real endpoints:
1. Brand: name, logo upload (Supabase Storage, SVG/PNG ≥128px validation), accent colour (apply live as a CSS variable, with contrast check), custom login domain field (stored; show DNS instructions).
2. Team: invite users with roles (owner, manager, finance), change role, deactivate; owner cannot remove the last owner.
3. Security: enforce 2FA per role, login alerts toggle, session timeout, audit log viewer (filter by actor/entity/action/date, diff view of before/after).
4. Referrer rules: referral-exclusion list (publishers who skip the referrer hop) with plain-words explanation.
5. Webhooks: add endpoint, choose events (click.blocked, conversion.created/approved/rejected, offer.capped, payout.paid), HMAC-SHA256 signature header, delivery log with retry and "Send test".
6. API keys: create (shown once), name, scopes (read/write per module), last used, revoke. Bearer auth for /api/v1 using hashed keys, per-key rate limits.
7. IP allowlist for the operator panel (not for the tracker), with a lockout-safe check (cannot save a list that excludes your current IP without confirmation).
8. Language & timezone: default timezone, default currency (locked once there are ledger entries), language en/ur with RTL switch persisted.
9. Fraud rules page (thresholds, weights, allow/block lists) from Phase 4 data.

Acceptance: changing accent colour, language and timezone persists and applies on reload; a revoked API key stops working immediately; webhook signature verifies with a sample script. Update STATUS.md and API.md.
```

---

## PHASE 12 — Platform owner (rent the software to operators)

**Files:** `platform_admin_operators/code.html`, `platform_admin_operator_detail/code.html`, `platform_admin_plans/code.html`, `platform_admin_invoices/code.html`

```
Read AGENTS.md and /docs/CONTEXT_SPEC.md. Attached: the four platform_admin_* screens.

Build the /platform area for the platform_owner role only (server-enforced; separate login path allowed).
1. OPERATORS: list with plan, status (trial/active/suspended), MRR, next invoice, usage bar (monthly clicks vs quota), filters, "New operator" (creates account + owner user + invite, applies plan).
2. OPERATOR DETAIL: plan & limits (clicks, domains, publishers with current usage), change plan, suspend/reactivate (suspension makes the tracker stop serving that account's offers and blocks panel login, with a visible reason), "Log in as" with audit, recent invoices, payments received (manual entries for bank transfer; Stripe adapter interface only), account details.
3. PLANS: create/edit plans (price, click quota, domain limit, publisher limit, AI assistant flag). Enforcement: the tracker stops or soft-warns at quota per setting; the panel blocks creating domains/publishers past limits. Usage counters come from ClickHouse rollups (stats_hourly/stats_daily), reset monthly.
4. INVOICES: auto-generate monthly invoices per operator on the 1st (worker), statuses draft/open/paid/overdue, send reminder (EmailProvider), mark paid with payment method and reference, export CSV. Overdue grace period setting then auto-suspend (with confirm).
5. Platform dashboard numbers (MRR, active operators, overdue) are computed, not hardcoded.

Acceptance: create operator → they can log in → usage counts clicks from the simulator → quota warning at 90% → suspend blocks tracker and panel → reactivate restores. Update STATUS.md and API.md.
```

---

## PHASE 13 — Hardening, QA, deployment

**Files:** koi nahi (poora project already hai)

```
Do a full hardening pass. Do not add features.

1. SECURITY REVIEW: walk every route in /services/api and /services/tracker and produce /docs/SECURITY_REVIEW.md. Check: authN/authZ on each route, accountId scoping, IDOR on every :id route, RLS enabled and tested on every tenant table, ClickHouse queries all scoped by account_id, mass-assignment (only whitelisted fields from Zod), rate limits, input size limits, SSRF on any URL the server fetches (publisher postback, webhooks, test-postback: block private IP ranges and metadata endpoints, enforce timeouts), open redirect on the click redirect (destinations only come from stored offer URLs), CSRF for cookie sessions, secure cookie flags, CORS, headers (helmet), secrets only server-side, PII in logs. Fix everything you find and list what you fixed.
2. TESTS: ensure unit tests for tracker, fraud, ledger, state machines; API tests for permissions (matrix of role × endpoint); an end-to-end script that does signup → approve → offer → click → postback → approve → payout. Add `npm test` and run it.
3. PERFORMANCE: list the 10 heaviest queries (Postgres and ClickHouse), review indexes (Postgres via migrations; ClickHouse ORDER BY, skip indexes, projections) with EXPLAIN, cap payload sizes, keep the 30–60 s Redis response cache for Overview and reports, virtualize long tables.
4. UX COMPLETENESS: audit every screen for loading, empty, error, and permission-denied states; icon-only buttons have tooltips and aria-labels; destructive actions confirm and offer undo; keyboard focus rings; dark mode and RTL visual check on every screen; 390px phone layout for Overview, alerts, conversion approvals and the whole partner portal.
5. OBSERVABILITY: structured logs with request id, an /admin/health endpoint for the owner (queue depth, last worker runs, error counts), error boundary in the UI with a "report" button.
6. DEPLOY: write /docs/DEPLOY.md: Dockerfiles per service (web, api, tracker, worker), a production docker-compose or platform-specific setup (Fly.io/Render/Cloud Run/VM, my choice, recommend one), Supabase Cloud project setup (migrations push, RLS check, Auth MFA settings, Storage buckets, backups/PITR), ClickHouse Cloud setup (users, TTLs, backups), managed Redis with persistence (AOF), Caddy for per-customer-domain automatic TLS in front of the tracker, tracker min 2 instances behind a load balancer, secrets list, Cloud/Cron schedule for workers, monitoring and alerts (stream lag, ClickHouse insert errors, 5xx, postback failures), backup/restore drill steps, and a launch checklist.
7. Finish with a table: every item in /docs/STATUS.md, status (done / partial / missing), and the honest list of what is still a stub (email provider, IP intel, SSL issuance, Stripe, Telegram).
```

---

## Fix prompts (jab Antigravity kuch bigaad de)

**A. Screen Stitch se alag dikh rahi hai**
```
The screen <name> no longer matches the attached Stitch file. Do a section-by-section visual diff against <file>.html (spacing, font sizes, colours via design tokens, radii, hover states, dark mode) and fix the differences without touching data fetching or business logic. List each difference you fixed.
```

**B. Kuch hardcoded/fake data reh gaya**
```
Search the whole codebase for hardcoded business data in /src (numbers, names like "Meridian Media", "PUB-204", dollar amounts, arrays of sample rows). Move anything that is not purely a label into the seed script and fetch it from the API instead. Report every file you changed.
```

**C. Naya phase purane ko toad raha hai**
```
Before changing anything: run the existing tests and `npm run build`. Then make only the change I asked for. After the change, re-run them and show the diff summary. If a previous phase's behaviour changes, stop and tell me instead of editing it.
```

**D. Context bhar gaya / AI bhatak raha hai**
```
Stop adding features. Re-read AGENTS.md, /docs/CONTEXT_SPEC.md and /docs/STATUS.md. Summarise in 10 lines where the project stands and what the next unchecked item is. Wait for my go-ahead.
```

**E. Ek screen ko fast wire karna (chhoti screens ke liye template)**
```
Attached: <screen>.html. Wire it to the backend following AGENTS.md. Steps: (1) list every piece of data on the screen and every control, (2) map each to an endpoint in CONTEXT_SPEC section 6, creating missing endpoints with Zod validation and role checks, (3) build the React feature in /apps/web/src/features/<module> using the shared UI kit, (4) add loading/empty/error states, (5) add seed data, (6) add at least one permission test and one happy-path test, (7) update STATUS.md and API.md. Do not change other screens.
```

---

## Ek cheez dhyan mein rakho

PRD ke hisaab se abhi ke sabse bade offers sirf 100k–185k lifetime clicks ke hain, yaani ClickHouse launch par zaroori nahi tha. Tumne isse isliye chuna ki bada traffic aaye to storage migrate na karna pade, aur ye theek decision hai. Bas ek rule yaad rakho: **editable ya paise wali cheez Postgres mein, events aur analytics ClickHouse mein**. Agent agar ClickHouse mein UPDATE karne ya Postgres mein events daalne lage, to Fix prompt C ya D se rok do.
