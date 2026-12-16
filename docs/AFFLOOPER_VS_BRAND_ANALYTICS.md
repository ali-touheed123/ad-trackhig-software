# Afflooper (`hadi.afflooper.com`) vs Brand Analytics — Detailed Gap Matrix & Comparison

**Generated:** 2026-12-16  
**Sources:**
- **Original (Afflooper):** [afflooper_features_ui.md](file:///d:/stitch_performance_marketing_tracking_platform/docs/afflooper_features_ui.md) & [afflooper_business_data.json](file:///d:/stitch_performance_marketing_tracking_platform/docs/afflooper_business_data.json)
- **New (Brand Analytics):** [App.tsx](file:///d:/stitch_performance_marketing_tracking_platform/apps/web/src/App.tsx), [core.ts](file:///d:/stitch_performance_marketing_tracking_platform/packages/shared/src/core.ts), [STATUS.md](file:///d:/stitch_performance_marketing_tracking_platform/docs/STATUS.md)

> **Scope Note:** AffPower / FraudNova (`affpower/*`) modules from Afflooper are excluded per your request.

---

## 1. High-Level Architecture & Stack Comparison

| Dimension | Afflooper (Original) | Brand Analytics (New) |
|---|---|---|
| **Architecture** | Single-tenant Laravel Blade monolith (`Vuexy` Bootstrap 4 + jQuery DataTables) | Multi-tenant SaaS monorepo (`apps/web` React/Vite, `services/api` & `services/tracker` Fastify, `services/worker`, `packages/shared`, `packages/fraud`) |
| **Database & Cache** | MySQL/Laravel session (`afflooper_session`) | Supabase PostgreSQL (37 RLS-enabled tables) + Redis/Upstash + ClickHouse analytics |
| **Multi-Tenancy & Auth** | Admin + Publisher/Sub-publisher login | 6 roles (`platform_owner`, `owner`, `manager`, `finance`, `publisher`, `sub_publisher`), Supabase Auth + TOTP 2FA + backup codes + IP allowlist |
| **UI / UX** | Light/dark Vuexy theme, LTR only, full-page reloads per route | Design-system tokens, `.dark` mode, RTL (`dir="rtl"` for Urdu) + logical CSS, `React.lazy` SPA |
| **Production Status** | Live on `hadi.afflooper.com` | Deployed on Vercel (`web` + `api` + `tracker` on Node 26; `DATABASE_URL` password update pending) |

---

## 2. Screen-by-Screen Feature & UI Parity Matrix

| Area / Module | Afflooper Routes | Brand Analytics Routes | Parity Status | Key Differences |
|---|---|---|---|---|
| **Dashboard / Overview** | `/admin/dashboard` | `/app` (`OverviewPage`) | **Brand Analytics Ahead** | Afflooper has summary cards + top publisher/offer tables; Brand Analytics adds 6 KPIs, period-over-period deltas, trend chart, and alerts. |
| **Networks** | `/admin/network`, `/admin/network/create`, `/admin/network/{id}/edit` | `/app/networks` (`NetworksPage`) | **Gap in Brand Analytics** | Afflooper has **104 named network software templates** (+ `Custom`) and `custom_tracking` / `custom_postback` / `custom_tracking_id` fields. Brand Analytics currently has **9 `postback_templates`**, `payoutType` (`CPA`/`CPL`/`RevShare`), `defaultCurrency`, and `holdDays`. |
| **Domains** | `/admin/domain`, `/admin/domain/create` | `/app/domains` (`DomainsPage`) | **Brand Analytics Ahead** | Both manage tracking domains; Brand Analytics adds automated DNS (`A`/`CNAME`) verification, `sslStatus` tracking, and Caddy `on_demand_tls` `/internal/caddy-allow`. |
| **Offers** | `/admin/offer`, `/admin/offer/create`, `/admin/offer/{id}/edit` | `/app/offers`, `/app/offers/new`, `/app/offers/:id/edit` | **Mixed (Feature & Field Diff)** | Afflooper has `referral_params[utm_source/utm_medium/utm_campaign]`. Brand Analytics adds separated `revenueMinor` + `payoutMinor`, `perCountryPayouts`, weighted `landingPages`, `states`/`os`/`browsers` targeting, `fallbackUrl`, `accessMode` (`open`/`approval_required`), bulk actions, CSV import, clone, and test-click. |
| **Publishers & Sub-Publishers** | `/admin/publisher`, `/admin/publisher/create`, `/admin/publisher/{id}/edit`, `/admin/publisher-activity` | `/app/publishers`, `/app/publishers/:id`, `/apply` | **Brand Analytics Ahead** | Both have publisher CRUD, payout overrides, and login-as impersonation. Brand Analytics adds public `/apply` signup + approve/reject workflow, publisher profile 7d stats, balance, and plan limit enforcement. |
| **Traffic / Clicks / Conversions** | `/admin/report-clicks`, `/admin/report-conversions`, `/admin/convert-to-conversion`, `/admin/get-user-agent` | `/app/traffic` (`TrafficHubPage`) | **Mixed** | Brand Analytics adds live SSE click stream and bulk conversion approve/reject/reverse queue with ledger integration. Afflooper has a manual **`convert-to-conversion`** action from a click and a **`get-user-agent`** lookup helper. |
| **Reports** | 4 separate pages: `/admin/report-networks`, `/admin/report-offers`, `/admin/report-publishers`, `/admin/report-clicks` | `/app/reports` (`ReportsPage`) | **Brand Analytics Ahead** | Brand Analytics unifies all dimensions into one flexible Report Builder with period comparison, saved views, scheduled email reports, and CSV/XLSX/PDF export. |
| **Finance & Billing** | `/admin/payment` | `/app/finance` (`FinancePage`) | **Brand Analytics Ahead** | Brand Analytics adds an immutable append-only ledger, publisher payout requests, payout batches + CSV export, advertiser invoices, and payments received. |
| **Notifications** | `/admin/notification`, `/admin/notification/create` | `/app/notifications` (`NotificationsPage`) | **Parity+** | Brand Analytics adds multi-channel delivery (in-app, email outbox, Telegram) and automated rule triggers. |
| **Settings / Customize / Profile** | `/admin/customize`, `/admin/profile` | `/app/settings` (`SettingsPage`) | **Brand Analytics Ahead** | Brand Analytics replaces 2 basic pages with 9+ dedicated settings tabs: Brand (logo, accent color, custom login domain), Team, Security & Audit log, Referrer rules, Webhooks, API keys, IP allowlist, Language & Timezone, Fraud rules, Plan & Billing. |
| **Partner / Publisher Portal** | `/publisher/dashboard` (impersonated via `login-publisher`) | `/partner`, `/partner/offers`, `/partner/reports`, `/partner/sub-publishers`, `/partner/payments` | **Brand Analytics Ahead** | Brand Analytics enforces strict server-side stripping of revenue/profit/network fields and gives sub-publishers scoped access. |
| **Platform Owner (SaaS)** | *Not present* | `/platform/operators`, `/platform/operators/:id`, `/platform/plans`, `/platform/invoices` | **New in Brand Analytics** | Full SaaS tenant management, plan quotas (90% warning, auto-suspend), and monthly platform invoicing. |

---

## 3. Field-by-Field Schema Comparison

### A. Networks
| Field | Afflooper | Brand Analytics (`networkInputSchema`) | Notes |
|---|---|---|---|
| Name | `name` | `name` | Parity |
| Software Template | `tracking` (**104** software options + `Custom`) | `softwareType` (**9** seeded `postback_templates`) | **Gap:** Need to expand `postback_templates` if you want all 104 options. |
| Custom Tracking / Postback | `custom_tracking_id`, `custom_tracking`, `custom_postback` | Derived from `postback_templates` | **Gap:** Per-network custom click-ID macro / custom postback override is not a separate field on `networks`. |
| Duplicate Conversions | `duplicate_conversion` | `allowDuplicateConversions` | Parity |
| Payout Type / Currency / Hold | *Not in Network form* | `payoutType`, `defaultCurrency`, `holdDays`, `status` | New in Brand Analytics |

### B. Offers
| Field | Afflooper | Brand Analytics (`offerInputSchema`) | Notes |
|---|---|---|---|
| Core | `name`, `domain`, `network`, `publishers[]` | `name`, `domainId`, `networkId`, `publisherIds`, `status`, `tags`, `vertical`, `accessMode` | Brand Analytics adds `tags`, `vertical`, `accessMode`, `status` |
| Targeting | `countries[]` (239), `devices[]` (4) | `countries[]`, `states[]`, `devices[]`, `os[]`, `browsers[]` | Brand Analytics adds `states`, `os`, `browsers` |
| Destination URLs | `pc_link`, `android_link`, `ios_link`, `tablet_link` | `defaultUrl`, `deviceUrls.{pc,android,ios,tablet}`, `overridePerDevice`, `landingPages[]` (weighted) | Brand Analytics adds `defaultUrl` + weighted split-testing `landingPages` |
| Money | `payout` (single value) | `revenueMinor`, `payoutMinor`, `perCountryPayouts[]`, `currency` | Brand Analytics separates advertiser revenue vs publisher payout (integer minor units) |
| Schedule & Filters | `timezone` (424), `days[]` (7), `expiry`, `proxy_check`, `https_enable`, `snapchat_open`, `unique_click` | `timezone`, `days[]`, `expiresAt`, `filters.{proxyCheck,httpsOnly,allowSnapchatBrowser,uniqueClick}` | Full parity |
| Caps | `daily`, `weekly`, `monthly`, `total` | `caps.{daily,weekly,monthly,total}`, `fallbackUrl` | Brand Analytics adds `fallbackUrl` when capped |
| Referrer & UTM | `referral` (4), `referral_params[utm_source, utm_medium, utm_campaign]` | `referrer` (`direct`, `facebook`, `google`, `youtube`) | **Gap:** `referral_params` (`utm_source`, `utm_medium`, `utm_campaign`) on offers is in Afflooper, not yet in Brand Analytics `offerInputSchema`. |

### C. Publishers
| Field | Afflooper | Brand Analytics | Notes |
|---|---|---|---|
| Identity | `name`, `email`, `password` | `name`, `company`, `email`, invite/auth via Supabase | Brand Analytics uses invite/signup flow instead of raw admin-set passwords |
| Role / Type | `type` (`publisher`, `sub-publisher`, `affpower`) | `type` (`publisher`, `sub_publisher`) | AffPower excluded |
| Assignments & Postback | `offers[]`, `postback` | `offerIds[]`, `assignAllActive`, `defaultPostbackUrl`, per-offer `payoutRates`, `canAddSubPublishers` | Brand Analytics adds per-offer payout overrides & sub-publisher permission flag |

---

## 4. Missing Afflooper Features Worth Considering
1. **104 Network Software Templates:** Expand `public.postback_templates` from 9 to match Afflooper's 104 tracking software options (or add `custom_tracking` / `custom_postback` overrides per network).
2. **Offer UTM Referral Params:** `referral_params[utm_source]`, `referral_params[utm_medium]`, `referral_params[utm_campaign]` on offers when using referrer bounce (`facebook`/`google`/`youtube`).
3. **Manual Click → Conversion Action:** Afflooper's `/admin/convert-to-conversion` lets an operator manually convert a logged click into a conversion from the clicks table.
4. **User-Agent Parser Helper:** Afflooper's `/admin/get-user-agent` utility (optional/low priority).

---

## 5. Extracted Afflooper Data Inventory (Ready for Decision)
Saved in [afflooper_business_data.json](file:///d:/stitch_performance_marketing_tracking_platform/docs/afflooper_business_data.json):
- **Offers:** `980`
- **Networks:** `307`
- **Domains:** `4`
- **Publishers:** `3`
- **Network Software Templates:** `104` named options (+ `Custom`)

### Recommended Next Decisions
1. **Production DB Connection:** Fix `DATABASE_URL` (Transaction pooler, port `6543`) in Vercel so Brand Analytics' live dashboard loads cleanly.
2. **Templates & Missing Features:** Decide whether to:
   - Seed Afflooper's **104 Network Software templates** into `postback_templates`
   - Add `referral_params` (UTM params) and manual **Click → Conversion** to Brand Analytics
3. **Data Migration:** Decide whether to import any of the **307 networks / 980 offers / 4 domains / 3 publishers** from `afflooper_business_data.json` into your Brand Analytics workspace (`TEN-101` / `HadiCPA`), or start fresh.
