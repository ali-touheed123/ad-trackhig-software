# Brand Analytics — Build Status

> Updated after every phase/task. See `/docs/CONTEXT_SPEC.md` §7 for screen-to-data mappings.

## Phases
- [x] **Phase 0:** Repo, monorepo workspaces, Docker (Redis + ClickHouse), Supabase local dev, ClickHouse migration runner, `AGENTS.md`, design tokens, `STATUS.md`, `API.md`, `npm run doctor`
- [x] **Phase 1:** App shell, layouts (`OperatorLayout`, `PartnerLayout`, `PlatformLayout`, `PublicLayout`), routing, theme/direction/range stores, shared UI kit, `/dev/ui-kit`, login skeleton
- [x] **Phase 2:** Auth (Supabase Auth + TOTP MFA + backup codes), multi-tenancy RLS + tests, sessions, publisher signup (`/apply`) + approve/reject, seed script
- [x] **Phase 3:** Core CRUD — Networks, Domains (DNS check), Offers list + Create/Edit Offer + CSV import
- [x] **Phase 4:** Tracker service (`/go-go`, `/postback`, `/healthz`), Redis rules cache, ingest worker (`events:click`, `events:conversion`), Fraud Engine v1, simulator & load test
- [x] **Phase 5:** Traffic — Clicks log + live SSE stream, Conversion review queue, bulk actions, ledger/audit integration, auto-approval worker
- [x] **Phase 6:** Aggregation layer (`stats_hourly`, `stats_daily`, `StatsService`), Overview dashboard, Report builder, saved views, CSV/XLSX/PDF export, scheduled reports
- [x] **Phase 7:** Publishers module, Add publisher drawer, Applications tab, Publisher profile, payout overrides, login-as impersonation, plan limits
- [x] **Phase 8:** Finance — Append-only ledger, balances, payout requests, payout batches + CSV, advertiser invoices, payments received, Partner Payments
- [x] **Phase 9:** Publisher portal (`/partner/*`) — Home, Offers catalogue + link builder + request access, Reports, Sub-publishers, Notifications
- [x] **Phase 10:** Notifications (in-app/email/Telegram providers) + Automations builder & background worker
- [x] **Phase 11:** Settings (Brand, Team, Security/Audit log, Referrer rules, Webhooks, API keys, IP allowlist, Language/Timezone, Fraud rules)
- [x] **Phase 12:** Platform owner (`/platform/*`) — Operators, Operator detail, Plans + quota enforcement, Monthly invoices + auto-suspend, Operator Plan & Billing view
- [x] **Phase 13:** Security review, full test suite, performance audit, UX/RTL/mobile audit, observability, `/docs/DEPLOY.md`

## Screens & Modules Checklist (CONTEXT_SPEC §7)
- [x] `login` (with 2FA step)
- [x] `publisher_signup` (with awaiting approval state)
- [x] `overview`
- [x] `offers`
- [x] `create_offer` (create + edit)
- [x] `networks`
- [x] `domains`
- [x] `publishers`
- [x] `add_publisher_drawer`
- [x] `publisher_profile`
- [x] `clicks_log`
- [x] `conversion_review_queue`
- [x] `reports`
- [x] `finance`
- [x] `notifications`
- [x] `automations`
- [x] `settings`
- [x] `publisher_portal_home`
- [x] `publisher_portal_offers`
- [x] `publisher_portal_reports`
- [x] `publisher_portal_payments`
- [x] `platform_admin_operators`
- [x] `platform_admin_operator_detail`
- [x] `platform_admin_plans`
- [x] `platform_admin_invoices`
- [x] `ui_states_overlays` (shared UI kit)

## Phase 13 Final Status & Honest Stub Inventory
| Module / Area | Status | Notes |
|---|---|---|
| Phases 0–13 Core Platform | Done | All 13 phases implemented, typechecked, built, and tested |
| Security & Performance Hardening | Done | See `/docs/SECURITY_REVIEW.md` and Postgres/ClickHouse index migrations |
| Deployment & Observability | Done | Per-service Dockerfiles, `/docs/DEPLOY.md`, `/api/v1/admin/health` |

### Active Stubs / External Integrations Requiring Production Credentials
- **EmailProvider:** Queues messages in `public.mail_outbox` (ready for Resend/Postmark SMTP adapter).
- **IP Intel:** Uses `CidrIpIntel` locally; switches to `HttpIpIntel` when `IP_INTEL_API_URL` is configured.
- **SSL Issuance:** Delegated to Caddy `on_demand_tls` via `/api/v1/internal/caddy-allow` in production.
- **Stripe Billing:** `StripeBillingAdapterStub` interface defined; manual/bank transfer payments active.

## Production Readiness Audit (2026-12-15)
- **Verdict:** **NOT PRODUCTION READY** (see [PRODUCTION_AUDIT_REPORT.md](file:///d:/stitch_performance_marketing_tracking_platform/docs/PRODUCTION_AUDIT_REPORT.md)).
- **Live Status:** `/` returns `200`; `/login` and `/healthz` return `404`; `/api/v1/*`, `/go-go`, `/postback` return `500 FUNCTION_INVOCATION_FAILED`. Supabase Cloud DB (`hizukhmlazdfqfjkoupo`) has 37 RLS-enabled tables.
- **Local Category A Fixes Applied (un-deployed):** `apps/web/vercel.json` SPA rewrite, `ioredis` `.on('error')` + `lazyConnect` guards, fail-closed `workerTick.ts` secret check, ESLint unused-var fixes.
- **Telegram Alerts:** Calls Telegram Bot API when encrypted bot token & chat ID are configured in `integration_settings`.

## UX Smoothness & Onboarding Upgrade (2026-12-24)
- **Overview (`OverviewPage.tsx`):** Added dismissible 4-step Quick Start Guide (Tracking Domain → Ad Network → Create Offer → Publisher & Link) with live completion badges.
- **Domains (`DomainsPage.tsx`):** Replaced generic `127.0.0.1`/Caddy wording with clear Step 1 (`A` record `76.76.21.21` / `CNAME` `cname.vercel-dns.com`) + Step 2 DNS instructions and human-friendly status pills (`Connected`, `Waiting for DNS`, `DNS Mismatch`).
- **Offers (`OffersPage.tsx`, `OfferFormPage.tsx`):** Auto-selected first publisher in Link Builder drawer so live tracking URLs appear immediately without `{publisher_id}` placeholder, added `Open live test click` button + plain-English hints, and added unverified-domain warning + workspace domain default option on Offer Form.
- **DNS Verification (`env.ts`, `domains.ts`):** Defaulted `trackerPublicIp`/`trackerCname` to Vercel (`76.76.21.21` / `cname.vercel-dns.com`), accepted Vercel DNS CNAME/A targets in `/domains/:id/check-dns`, and auto-marked `ssl_status = 'valid'` on verification.
