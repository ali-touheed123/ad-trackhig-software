# Brand Analytics — Afflooper Feature & Data Integration Plan

**Purpose:** Exact implementation blueprint to add the missing Afflooper features and (optionally) import Afflooper's extracted data into Brand Analytics without breaking multi-tenancy, RLS, ledger integrity, or tracker isolation.

**Reference Files:**
- Extracted Data: [afflooper_business_data.json](file:///d:/stitch_performance_marketing_tracking_platform/docs/afflooper_business_data.json) (`980` offers, `307` networks, `4` domains, `3` publishers, `104` network software options)
- Gap Matrix: [AFFLOOPER_VS_BRAND_ANALYTICS.md](file:///d:/stitch_performance_marketing_tracking_platform/docs/AFFLOOPER_VS_BRAND_ANALYTICS.md)

---

## Part 1: Expand Network Software Templates (9 → 104+) & Custom Overrides

### 1.1 Database Migration (`db/supabase/migrations/20261216000013_afflooper_parity.sql`)
1. Insert all remaining software types from `afflooper_business_data.json` (`dropdowns['/admin/network/create']`) into `public.postback_templates` using `on conflict (software_type) do nothing`.
   - For software types with known macros (e.g., Affise, Everflow, HasOffers, Cake, Peerfly, Maxbounty, HitPath, Offer18, Trackier, Voluum, RedTrack), store their exact `url_pattern` and `macro_map`.
   - For generic/unmapped templates, default `url_pattern` to `'https://{domain}/postback?c={click_id}&payout={payout}&status={status}&txn={txn_id}'`.
2. Add optional per-network override columns on `public.networks`:
   ```sql
   alter table public.networks
     add column if not exists custom_tracking_param text,
     add column if not exists custom_postback_url text;
   ```

### 1.2 Shared Schema & API (`packages/shared`, `services/api`)
- **`packages/shared/src/core.ts`:** Extend `networkInputSchema` with optional `customTrackingParam: z.string().max(64).optional()` and `customPostbackUrl: z.string().max(500).optional()`.
- **`services/api/src/routes/networks.ts`:** Persist `custom_tracking_param` / `custom_postback_url` on `POST /networks` and `PATCH /networks/:id`, and return `customPostbackUrl` (if set) in `GET /networks/:id/postback-template`.

### 1.3 Frontend (`apps/web/src/pages/NetworksPage.tsx`)
- Replace the basic `<select>` with a searchable dropdown (filtering all 104+ `postback_templates`) and add optional inputs for **Custom Click ID Macro** and **Custom Postback Pattern** when `softwareType === 'Custom'` (or when overriding).

---

## Part 2: Offer `referral_params` (`utm_source`, `utm_medium`, `utm_campaign`)

### 2.1 Database & Schema
- **Migration:** `alter table public.offers add column if not exists referral_params jsonb not null default '{}'::jsonb;`
- **`packages/shared/src/core.ts`:** Add to `offerInputSchema`:
  ```ts
  referralParams: z.object({
    utmSource: z.string().max(120).optional().or(z.literal('')),
    utmMedium: z.string().max(120).optional().or(z.literal('')),
    utmCampaign: z.string().max(120).optional().or(z.literal('')),
  }).default({}),
  ```

### 2.2 Tracker & Frontend
- **`services/tracker/src/lib/rulesCache.ts`:** Include `referral_params` in the cached offer object (`CachedOffer`).
- **`services/tracker/src/routes/click.ts`:** When building `destinationUrl` (or bounce URL), append non-empty `utm_source`, `utm_medium`, and `utm_campaign` query parameters if `offer.referrer !== 'direct'`.
- **`apps/web/src/pages/OfferFormPage.tsx`:** Show the 3 UTM inputs (`utm_source`, `utm_medium`, `utm_campaign`) under **Referrer Rules** whenever `referrer !== 'direct'`.

---

## Part 3: Manual Click → Conversion (`convert-to-conversion`)

### 3.1 Backend (`services/api/src/routes/traffic.ts`)
- Add `POST /api/v1/clicks/:clickId/convert` guarded by `[requireAuth, requirePermission('conversions:write')]`:
  1. Look up the click in Redis (`click:{clickId}`) or ClickHouse (`brand_analytics.click_events` scoped by `account_id = auth.accountId`).
  2. Check `networks.allow_duplicate_conversions` (reject `409` if duplicate exists and duplicates are disallowed).
  3. Insert the conversion into `public.conversions` (`status = 'approved'`, `revenue_minor`, `payout_minor`, `currency`, `click_id`, `offer_id`, `publisher_id`, `account_id`).
  4. Write the corresponding append-only `public.ledger_entries` row and `public.audit_logs` entry (`action: 'click.converted_manually'`).

### 3.2 Frontend (`apps/web/src/pages/TrafficHubPage.tsx`)
- In the **Clicks Log** tab, add a row action button **"Convert"** (visible to `owner` / `manager` / `finance` with `conversions:write`) that opens a confirmation modal (optional payout override) and calls `POST /api/v1/clicks/:clickId/convert`.

---

## Part 4: Data Migration Script (`scripts/import-afflooper.ts`)

Create a dry-run-first script (`npx tsx scripts/import-afflooper.ts --dry-run` → `--apply`) reading `docs/afflooper_business_data.json` and importing into target `account_id` (`TEN-101` / `HadiCPA`):

| Afflooper Entity | Count | Target Postgres Table | Key Field Mapping |
|---|---|---|---|
| **Domains** | `4` | `public.domains` | `domain` → `name`, `status` → `'pending_dns'` (re-verify DNS after pointing CNAME) |
| **Networks** | `307` | `public.networks` | `name` → `name`, `tracking` → `software_type`, `duplicate_conversion` → `allow_duplicate_conversions`, generate `NET-###` `display_code` |
| **Offers** | `980` | `public.offers` | `name` → `name`, `pc_link`/`android_link`/`ios_link`/`tablet_link` → `device_urls` & `default_url`, `Math.round(Number(payout) * 100)` → `payout_minor` (and `revenue_minor`), `countries` → ISO-2 array, `devices` (`PC`/`Android`/`IOS`/`Tablet`) → lowercase `['pc','android','ios','tablet']`, `daily/weekly/monthly/total` → `caps`, `expiry` → `expires_at`, generate `OFR-####` `display_code` |
| **Publishers** | `3` | `public.publishers` | `name`, `email`, `type` (`sub-publisher` → `'sub_publisher'`), `postback` → `default_postback_url`, generate `PUB-###` `display_code` *(skip `affpower` type)* |

> **Important:** Run with `--dry-run` first to inspect any malformed URLs, missing country codes, or duplicate names before running `--apply`. After `--apply`, flush/warm Redis offer/network/publisher caches.

---

## Part 5: Verification Checklist After Implementation
1. Apply migration locally & run RLS + unit/integration tests (`npm run typecheck`, `npm run lint`, `npm run build`, `npm test`).
2. Test UI flows via Playwright on localhost (`NetworksPage` 104+ templates, `OfferFormPage` UTM params, `TrafficHubPage` manual convert).
3. Request approval before running any migration or data import against production Supabase (`hizukhmlazdfqfjkoupo`).
