# AGENTS.md — Brand Analytics Engineering Rules

> **Auto-loaded every turn.** Keep this file concise (under 20,000 bytes). Full backend specification lives in `/docs/CONTEXT_SPEC.md` and visual tokens live in `/docs/DESIGN_SYSTEM.md`.

## 1. Before Starting Any Task
- Always read `/docs/CONTEXT_SPEC.md` and `/docs/STATUS.md` before writing code.
- Stitch screens live in `/design/stitch/<name>/code.html`. When a prompt says "attached `<name>`", read `/design/stitch/<name>/code.html` as the visual source of truth.
- If `/docs/CONTEXT_SPEC.md` and Stitch HTML ever disagree: **backend behaviour follows `/docs/CONTEXT_SPEC.md`**, **visuals and layout follow Stitch HTML**.

## 2. Architecture & Folder Layout (CONTEXT_SPEC §9)
- Monorepo workspaces: `/apps/web`, `/services/api`, `/services/tracker`, `/services/worker`, `/packages/shared`, `/db/supabase`, `/db/clickhouse`, `/scripts`, `/docs`.
- **Control plane (Supabase Postgres):** accounts, users, publishers, networks, domains, offers, assignments, conversions (current state), append-only ledger, payouts, invoices, notifications, automations, settings, audit log, API keys, webhooks, saved reports.
- **Data plane (ClickHouse):** `click_events`, `conversion_events` (append-only via `ReplacingMergeTree(version)`), materialized-view rollups (`stats_hourly`, `stats_daily`).
- **Hot path (Redis):** offer/publisher/domain rule cache, click-context cache (TTL 30d), rate/flood/cap counters, Redis Streams (`events:click`, `events:conversion`), pub/sub (`live:{account_id}`).
- **Strict boundary:** Never store raw click events in Postgres. Never `UPDATE` in ClickHouse or store editable business/money state in ClickHouse. Keep all event reads/writes behind `EventStore` and `StatsService` interfaces.
- **Tracker isolation:** `/services/tracker` must never use panel session auth and must never call Supabase on the hot path.

## 3. Multi-Tenancy, Security & Auth
- Every tenant table in Postgres has `account_id` + RLS enabled + an automated RLS policy test.
- Every ClickHouse query must go through a helper that requires `account_id` (first column in `ORDER BY`).
- `account_id` comes **only** from the verified session/JWT—never from request body or query params.
- **API-only browser boundary:** The browser talks only to `/services/api` (`/api/v1`). Never expose the Supabase service-role key to the browser and never query ClickHouse from the browser.
- Enforce permissions server-side on every endpoint via one central role-permission map (`platform_owner`, `owner`, `manager`, `finance`, `publisher`, `sub_publisher`).
- All SQL must be parameterized; report dimensions and metrics must be validated against an explicit whitelist.

## 4. Data Conventions
- **Money:** Integer minor units + ISO 4217 currency code (e.g. `amountMinor`, `currency`). Never use floats for money. Revenue and payout are always separate fields.
- **Time:** Store UTC (`timestamptz` in Postgres, `DateTime64(3, 'UTC')` in ClickHouse). Display in the viewer's timezone. Evaluate offer weekday schedules in the **offer's own timezone**.
- **IDs:** Public IDs in URLs must be opaque (nanoid, 12+ chars). Human codes (`OFR-1042`, `PUB-204`, `NET-101`) live in `displayCode`.

## 5. Frontend & UI Standards
- No hardcoded business data in UI components; sample/seed data belongs only in `/scripts` and `/db/supabase/seed.sql`.
- Every list uses server-side pagination, search (`q`), sort, and filters, and implements skeleton loading, empty state, and error state with retry.
- Use CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end`) so RTL (`dir="rtl"` for Urdu) works cleanly. All UI strings go through an i18n helper.
- Keep components focused and modular; use design tokens from `/docs/DESIGN_SYSTEM.md` (light + dark via `.dark` class).

## 6. Workflow & Safety
- After every task: run `npm run typecheck` and `npm test`, update `/docs/STATUS.md` and `/docs/API.md`, and summarise what changed in ≤10 lines.
- **Never** run destructive commands (`DROP`, `RESET`, `rm -rf`, `git push --force`) or touch any remote Supabase/ClickHouse project without explicit user approval.

## 7. Browser Verification Protocol
- Whenever building or modifying UI, routes, or interactive features, start or connect to the local dev server.
- Use Playwright MCP tools (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_console_messages`, `browser_take_screenshot`) to click through every changed flow.
- Restrict navigation strictly to `localhost` / `127.0.0.1` and cap exploratory loops at 15 actions.
- Never mark a UI task complete until verifying zero uncaught console errors, zero failed network requests, and confirming the rendered layout.
