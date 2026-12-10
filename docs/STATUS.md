# Brand Analytics — Build Status

> Updated after every phase/task. See `/docs/CONTEXT_SPEC.md` §7 for screen-to-data mappings.

## Phases
- [x] **Phase 0:** Repo, monorepo workspaces, Docker (Redis + ClickHouse), Supabase local dev, ClickHouse migration runner, `AGENTS.md`, design tokens, `STATUS.md`, `API.md`, `npm run doctor`
- [ ] **Phase 1:** App shell, layouts (`OperatorLayout`, `PartnerLayout`, `PlatformLayout`, `PublicLayout`), routing, theme/direction/range stores, shared UI kit, `/dev/ui-kit`, login skeleton
- [ ] **Phase 2:** Auth (Supabase Auth + TOTP MFA + backup codes), multi-tenancy RLS + tests, sessions, publisher signup (`/apply`) + approve/reject, seed script
- [ ] **Phase 3:** Core CRUD — Networks, Domains (DNS check), Offers list + Create/Edit Offer + CSV import
- [ ] **Phase 4:** Tracker service (`/go-go`, `/postback`, `/healthz`), Redis rules cache, ingest worker (`events:click`, `events:conversion`), Fraud Engine v1, simulator & load test
- [ ] **Phase 5:** Traffic — Clicks log + live SSE stream, Conversion review queue, bulk actions, ledger/audit integration, auto-approval worker
- [ ] **Phase 6:** Aggregation layer (`stats_hourly`, `stats_daily`, `StatsService`), Overview dashboard, Report builder, saved views, CSV/XLSX/PDF export, scheduled reports
- [ ] **Phase 7:** Publishers module, Add publisher drawer, Applications tab, Publisher profile, payout overrides, login-as impersonation, plan limits
- [ ] **Phase 8:** Finance — Append-only ledger, balances, payout requests, payout batches + CSV, advertiser invoices, payments received, Partner Payments
- [ ] **Phase 9:** Publisher portal (`/partner/*`) — Home, Offers catalogue + link builder + request access, Reports, Sub-publishers, Notifications
- [ ] **Phase 10:** Notifications (in-app/email/Telegram providers) + Automations builder & background worker
- [ ] **Phase 11:** Settings (Brand, Team, Security/Audit log, Referrer rules, Webhooks, API keys, IP allowlist, Language/Timezone, Fraud rules)
- [ ] **Phase 12:** Platform owner (`/platform/*`) — Operators, Operator detail, Plans + quota enforcement, Monthly invoices + auto-suspend, Operator Plan & Billing view
- [ ] **Phase 13:** Security review, full test suite, performance audit, UX/RTL/mobile audit, observability, `/docs/DEPLOY.md`

## Screens & Modules Checklist (CONTEXT_SPEC §7)
- [ ] `login` (with 2FA step)
- [ ] `publisher_signup` (with awaiting approval state)
- [ ] `overview`
- [ ] `offers`
- [ ] `create_offer` (create + edit)
- [ ] `networks`
- [ ] `domains`
- [ ] `publishers`
- [ ] `add_publisher_drawer`
- [ ] `publisher_profile`
- [ ] `clicks_log`
- [ ] `conversion_review_queue`
- [ ] `reports`
- [ ] `finance`
- [ ] `notifications`
- [ ] `automations`
- [ ] `settings`
- [ ] `publisher_portal_home`
- [ ] `publisher_portal_offers`
- [ ] `publisher_portal_reports`
- [ ] `publisher_portal_payments`
- [ ] `platform_admin_operators`
- [ ] `platform_admin_operator_detail`
- [ ] `platform_admin_plans`
- [ ] `platform_admin_invoices`
- [ ] `ui_states_overlays` (shared UI kit)
