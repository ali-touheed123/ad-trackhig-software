# Subdomain Multi-Tenant SaaS — Implementation & Verification Checklist

**Production Domain:** `hadicpanetwork.com` (`www.hadicpanetwork.com` = main, `*.hadicpanetwork.com` = agency subdomains)  
**Initial Tenant (`TEN-101`):** `haider.hadicpanetwork.com` (`HadiCPA`)  
**Hosting Stack:** Cloudflare Free DNS + Free Universal SSL + Free Cloudflare Worker Proxy → Vercel Hobby (`ad-trackhig-software.vercel.app`) + Supabase Free (`hizukhmlazdfqfjkoupo`)  
**Status:** Phase 2 Plan Approved / Task File Created — Ready for Phase 4

---

## 1. Database Migration (`db/supabase/migrations/`)
- [x] Create `db/supabase/migrations/20261222000018_account_subdomains.sql`:
  - [x] Add `subdomain text`, `subdomain_enabled boolean not null default true`, `deleted_at timestamptz` to `public.accounts`.
  - [x] Add unique index `idx_accounts_subdomain_unique` on `lower(subdomain)` (`WHERE subdomain IS NOT NULL AND deleted_at IS NULL`).
  - [x] Add `CHECK` constraint enforcing `^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])?$` and blocking reserved slugs (`www`, `api`, `app`, `admin`, `platform`, `mail`, `cdn`, `track`, `assets`, `ba-assets`, `static`, `support`, `billing`, `send`).
  - [x] Backfill `TEN-101` (`HadiCPA`) with `subdomain = 'haider'`.
- [x] Apply migration to Supabase (`hizukhmlazdfqfjkoupo`) and verify schema & constraints.

---

## 2. Backend API & Security (`services/api`)
- [x] **`services/api/src/lib/env.ts`:** Add `platformRootDomain` (`PLATFORM_ROOT_DOMAIN`, default `hadicpanetwork.com`) and `proxyHostSecret` (`PROXY_HOST_SECRET`).
- [x] **`services/api/src/lib/tenantHost.ts`:**
  - [x] Verify HMAC-signed `x-tenant-host` + `x-tenant-ts` + `x-tenant-sig` using `PROXY_HOST_SECRET` (`±300s` window, `timingSafeEqual`). Never trust raw `X-Forwarded-Host`.
  - [x] Extract 1st-level subdomain from verified host; distinguish `mode: 'main'` vs `mode: 'tenant'`.
  - [x] Resolve `public.accounts` by `lower(subdomain)` with Redis caching (`tenant:sub:<slug>`).
- [x] **`services/api/src/app.ts`:** Dynamic CORS origin validator allowing `env.corsOrigin`, `https://hadicpanetwork.com`, `https://www.hadicpanetwork.com`, and `https://<valid-slug>.hadicpanetwork.com`.
- [x] **`services/api/src/routes/public.ts`:**
  - [x] Add `GET /api/v1/public/tenant-context` returning `{ mode, rootDomain, tenant }`.
  - [x] Scope `POST /api/v1/public/applications` (`/apply`) strictly to `tenant.id` when on an agency subdomain.
- [x] **`services/api/src/routes/auth.ts` & `services/api/src/middleware/auth.ts`:**
  - [x] On `mode === 'tenant'`: block missing/disabled/deleted subdomains (`404`/`403`), block `suspended` workspaces (`403 ACCOUNT_SUSPENDED`), and block `platform_owner` or users whose `account_id !== tenant.id` (`403 WRONG_WORKSPACE`) on both `/auth/login` and `authenticateRequest`.
  - [x] Use verified request origin for `/auth/forgot` reset links.
  - [x] Preserve full backward compatibility on `mode === 'main'` (`www.hadicpanetwork.com`).
- [x] **`services/api/src/routes/platform.ts`:**
  - [x] Add `GET /platform/subdomains/check?slug=...` (format, reserved check, availability).
  - [x] Update `POST /platform/operators` to auto-generate/accept `subdomain`, validate uniqueness (`409`), and create tenant.
  - [x] Update `PATCH /platform/operators/:id` to allow Super Admin to edit `subdomain` and toggle `subdomainEnabled` (and invalidate Redis cache).
  - [x] Add `DELETE /platform/operators/:id` soft-delete (`deleted_at = now()`, `status = 'suspended'`, `subdomain_enabled = false`, revoke sessions).

---

## 3. Frontend Dynamic Subdomain & Branding (`apps/web`)
- [x] **`apps/web/src/stores/useTenant.tsx`:** Boot-time `GET /public/tenant-context`, apply `brandName` / `logoUrl` / `accentColor`, render clean 404 (invalid/disabled) and Suspended screens, and block `/platform/*` on tenant subdomains.
- [x] **`apps/web/src/App.tsx`, `LoginPage.tsx`, `PublisherSignupPage.tsx`:** Wire `TenantProvider`, display agency branding on `/login` and `/apply`.
- [x] **`apps/web/src/pages/PlatformOperatorsPage.tsx` & `PlatformOperatorDetailPage.tsx`:**
  - [x] Auto-generate suggested subdomain from agency name (`Hashim Marketing` → `hashim-marketing.hadicpanetwork.com`).
  - [x] Live subdomain availability check badge.
  - [x] Subdomain edit, enable/disable toggle, and archive/soft-delete controls in operator detail.

---

## 4. Cloudflare Worker & Wildcard DNS (`infra/cloudflare-subdomain-proxy/`)
- [ ] Create `infra/cloudflare-subdomain-proxy/worker.ts` and `wrangler.toml`:
  - [ ] Bypass reserved hosts (`www`, `cdn`, `mail`, `send`, `rsend`, etc.).
  - [ ] Sign `x-tenant-host`, `x-tenant-ts`, `x-tenant-sig` with `PROXY_HOST_SECRET` and proxy to `https://ad-trackhig-software.vercel.app`.
  - [ ] Rewrite upstream `Location` redirects back to the agency subdomain and stream SSE responses cleanly.
- [ ] Deploy Cloudflare Worker (`wrangler deploy`) and set `PROXY_HOST_SECRET` in both Cloudflare Worker and Vercel (`ad-trackhig-software`).
- [ ] Configure Cloudflare DNS (`CNAME * -> ad-trackhig-software.vercel.app`, Proxied), SSL/TLS **Full (strict)**, and Worker Route `*.hadicpanetwork.com/*`.

---

## 5. Typecheck, Push & Live Production Verification
- [ ] Run `npm run typecheck` across all workspaces.
- [ ] Commit & push to `origin/master` (`ad-trackhig-software`).
- [ ] Verify live:
  - [ ] Main domain (`www.hadicpanetwork.com`) works (landing, `/admin`, `/platform`, backward-compatible `/app`).
  - [ ] `haider.hadicpanetwork.com` loads `HadiCPA` branding, login works (`haiderhai@hadicpanetwork.com`), `/app` works.
  - [ ] Creating a new agency auto-generates & validates subdomain; duplicate subdomain rejected (`409`).
  - [ ] Cross-tenant login / API access blocked (`403`).
  - [ ] `platform_owner` blocked on agency subdomain (`403`).
  - [ ] Suspended/disabled/invalid subdomain blocked safely.
  - [ ] HTTPS & wildcard SSL verified; `www`, `cdn`, `mail` unaffected.
