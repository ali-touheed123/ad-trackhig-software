# Brand Analytics — Complete Production Readiness Audit Report

**Audit Date:** 2026-12-15  
**Target Environment:**
- **Frontend / Vercel Services:** `https://ad-trackhig-software.vercel.app`
- **Database:** Supabase Cloud (`hizukhmlazdfqfjkoupo`, `eu-west-1`, PostgreSQL `17.12.0.002`)
- **Redis:** Upstash Redis (Free Tier)
- **Analytics Plane (ClickHouse):** Not provisioned in production (Free tier skipped by owner)

**Final Verdict:** **NOT PRODUCTION READY**

---

## 1. Executive Summary
While the frontend static bundle (`https://ad-trackhig-software.vercel.app/`) loads `200 OK` and the Supabase Cloud PostgreSQL schema (all **37 tables** with RLS enabled) is cleanly provisioned and seeded, **the live production application is currently broken for all end-to-end user workflows**:
1. Direct navigation or page refresh to any SPA route (e.g., `/login`, `/app`, `/partner`, `/platform/operators`) returns **`404 NOT_FOUND`** due to a missing SPA rewrite in `apps/web`.
2. Every API endpoint (`/api/v1/admin/health`, `/api/v1/platform/operators`, `/api/v1/internal/caddy-allow`) and every tracking endpoint (`/go-go`, `/postback`) returns **`500 FUNCTION_INVOCATION_FAILED`** on Vercel Serverless.
3. `/healthz` returns **`404 NOT_FOUND`** because root `vercel.json` does not route `/healthz` to `api` or `tracker`.
4. A **P0 security vulnerability** was discovered in `services/api/src/routes/workerTick.ts`: `/api/v1/internal/worker-tick` executed unauthenticated whenever `CRON_SECRET` and `INTERNAL_API_SECRET` were both unset.

Four **Category A (safe)** code fixes were applied locally (SPA fallback in `apps/web/vercel.json`, `ioredis` `.on('error')` + `lazyConnect` guards in `api`/`tracker`, fail-closed auth in `workerTick.ts`, and 2 ESLint unused-var fixes). Production deployment of these fixes and Vercel environment-variable verification await explicit user approval.

---

## 2. Production Deployment Status
| Endpoint / Route | Live HTTP Status | Content / Error | Audit Status |
|---|---|---|---|
| `GET /` | `200 OK` | `text/html; charset=utf-8` (`<title>Brand Analytics</title>`) | **VERIFIED WORKING** |
| `GET /login` | `404 NOT_FOUND` | `text/plain` (`The page could not be found NOT_FOUND`) | **VERIFIED BROKEN** |
| `GET /healthz` | `404 NOT_FOUND` | `text/plain` (`NOT_FOUND`) | **VERIFIED BROKEN** |
| `GET /api/v1/admin/health` | `500` | `FUNCTION_INVOCATION_FAILED` | **VERIFIED BROKEN** |
| `GET /api/v1/platform/operators` | `500` | `FUNCTION_INVOCATION_FAILED` | **VERIFIED BROKEN** |
| `GET /api/v1/internal/caddy-allow?domain=example.com` | `500` | `FUNCTION_INVOCATION_FAILED` | **VERIFIED BROKEN** |
| `GET /go-go` | `500` | `FUNCTION_INVOCATION_FAILED` | **VERIFIED BROKEN** |
| `GET /postback` | `500` | `FUNCTION_INVOCATION_FAILED` | **VERIFIED BROKEN** |

---

## 3. Infrastructure Health
- **Vercel Services (`vercel.json`):** Defines `web` (`apps/web`, Vite), `api` (`services/api`, Fastify), and `tracker` (`services/tracker`, Fastify) with internal service binding `TRACKER_URL` on `api`. `services/worker` is intentionally omitted (replaced by `/api/v1/internal/worker-tick` + Cloudflare Worker cron).
- **Supabase Cloud (`hizukhmlazdfqfjkoupo`):** Healthy (`eu-west-1`, Postgres `17.12.0.002`).
- **Upstash Redis:** Configured externally; however, `services/api/src/lib/clients.ts` and `services/tracker/src/lib/clients.ts` use `ioredis` (`REDIS_URL`) rather than `@upstash/redis` (`UPSTASH_REDIS_REST_URL`), so if `REDIS_URL` (`rediss://...`) is missing in Vercel env vars, both services fall back to `redis://127.0.0.1:6379`.
- **ClickHouse Cloud:** Not provisioned in production (analytics/ClickHouse queries fall back or fail if `CLICKHOUSE_URL` is unset).

---

## 4. Frontend Audit
- **Framework & Routing (`apps/web/src/App.tsx`):** React + Vite + React Router with route-level `React.lazy()` and role guards (`RequireRole`).
- **API Client (`apps/web/src/lib/api.ts`):** Uses `VITE_API_URL ?? '/api/v1'`, attaches `Authorization: Bearer` and `x-session-id` from `sessionStorage`, handles `401` redirects.
- **Confirmed Defect (P1):** `apps/web/vercel.json` did not exist, causing direct visits/reloads on `/login`, `/app/*`, `/partner/*`, `/platform/*` to return `404 NOT_FOUND`. *(Fixed locally in Category A).*
- **Live Browser Journey:** Blocked past `/` because `/login` returned `404` and `/api/v1/*` returned `500`.

---

## 5. Backend Audit
- **Control Plane (`services/api`):** 18 route modules registered under `/api/v1`, Zod validation, Fastify `@fastify/helmet`, `@fastify/cors`, `@fastify/cookie`, `@fastify/rate-limit`.
- **Tracking Engine (`services/tracker`):** `/go-go`, `/postback`, `/healthz` with zero session auth and zero Supabase hot-path calls.
- **Root Causes of Production `500 FUNCTION_INVOCATION_FAILED`:**
  1. **Unhandled Redis `'error'` Event (`services/tracker/src/lib/clients.ts`, `services/api/src/lib/clients.ts`):** `tracker` instantiated `new Redis(env.redisUrl)` eagerly without `lazyConnect: true` and without `.on('error', ...)`. When `REDIS_URL` is missing/unreachable, `ioredis` emits an unhandled `'error'` event and crashes Node.js. *(Fixed locally in Category A).*
  2. **Import-Time Fatal Env Guards (`services/api/src/lib/env.ts`, `services/api/src/lib/crypto.ts`):** Throw `FATAL:` at module import time if `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, or `ENCRYPTION_KEY` is missing or left at dev default in `NODE_ENV=production`.
  3. **Vercel Env Gap Risk:** Code expects `REDIS_URL` (`rediss://...`) for `ioredis`, not `UPSTASH_REDIS_REST_URL`.
- **Unauthenticated Cron Endpoint (`services/api/src/routes/workerTick.ts`):** Previously skipped secret validation when `CRON_SECRET` and `INTERNAL_API_SECRET` were both unset. *(Fixed locally in Category A).*

---

## 6. Database Audit (READ-ONLY Live Inspection)
Inspected `hizukhmlazdfqfjkoupo` via read-only Supabase MCP queries and advisors:
- **Tables & RLS:** All **37 `public.*` tables** exist and have **`rowsecurity = true`** (`RLS` enabled).
- **Seeded Data Verified:** `plans` (1: `Growth`), `accounts` (1: `TEN-101` / `HadiCPA`), `users` (1: `owner@hadicpa.local`), `postback_templates` (9), `platform_settings` (1); all other 32 tables have `0` rows.
- **Security Advisors (`WARN`):**
  1. `function_search_path_mutable`: 5 functions (`public.set_updated_at`, `public.jwt_account_id`, `public.jwt_role`, `public.is_platform_owner`, `public.prevent_ledger_mutation`) lack fixed `SET search_path`.
  2. `anon_security_definer_function_executable` & `authenticated_security_definer_function_executable`: `public.custom_access_token_hook(event jsonb)` and `public.rls_auto_enable()` are executable by `anon`/`authenticated`.
  3. `auth_leaked_password_protection`: Disabled in Supabase Auth.
- **Performance Advisors:** 26 `unindexed_foreign_keys` (`INFO`), 44 `unused_index` (`INFO`, expected on fresh DB), 3 `multiple_permissive_policies` (`WARN` on `public.plans`, `public.platform_invoices`, `public.postback_templates`).

---

## 7. Security Audit
- **P0 — Unauthenticated `/api/v1/internal/worker-tick`** (`services/api/src/routes/workerTick.ts:62`): Fixed locally to fail closed (`503`) in production when `CRON_SECRET` / `INTERNAL_API_SECRET` is unset.
- **P1 — Supabase Security Advisor Warnings (Live DB):** Mutable `search_path` on 5 functions, `SECURITY DEFINER` RPC exposure (`custom_access_token_hook`, `rls_auto_enable`) to `anon`/`authenticated`, and disabled Leaked Password Protection. Requires Category C migration + Supabase Auth dashboard setting.
- **P2 — `/internal/caddy-allow` `trustProxy` IP Check** (`services/api/src/routes/domains.ts:12`): Trusts `req.ip` (`X-Forwarded-For` when `trustProxy: true`). Should require `INTERNAL_API_SECRET` unconditionally on Vercel/serverless.
- **P2 — `CORS_ORIGIN` Dev Default** (`services/api/src/lib/env.ts:24`): Defaults to `http://localhost:5173` if unset in production.
- **P2 — `sessionStorage` Token Persistence** (`apps/web/src/lib/api.ts:21`): Access token stored in `window.sessionStorage` (readable by XSS if any occurred) alongside `credentials: 'include'`.

---

## 8. UI/UX Audit
- **Design Tokens & Dark Mode (`apps/web/src/index.css`, `useTheme.tsx`):** `.dark` class toggles semantic CSS variables cleanly; `Select-String` found only 3 `bg-white` occurrences (2 hero badge overlays on `KpiCard.tsx`, 1 QR code container in `SettingsSecurityPage.tsx` for scanner readability).
- **RTL & Logical CSS:** `0` occurrences of non-logical directional Tailwind classes (`ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`) across `apps/web/src`.
- **Live Visual / Mobile Verification:** Blocked past `/` by production `404` on `/login` and `500` on `/api/v1/*`.

---

## 9. Performance Audit
- **Frontend Bundle (`npm run build`):** Vite build succeeded in `17.69s`. Code-splitting configured via `React.lazy()` and `manualChunks` (`recharts`, `tanstack`, `lucide`). Largest chunks: `recharts` (`468.23 kB` / `134.33 kB` gzip), `index` (`308.25 kB` / `94.14 kB` gzip), `tanstack` (`48.71 kB`), `SettingsPage` (`45.04 kB`).
- **Database:** 26 unindexed foreign keys flagged by Supabase advisor (`INFO`); minimal impact at current 0-row/1-row volume, should be indexed before scale.

---

## 10. Automation Audit
- **`/api/v1/internal/worker-tick` (`services/api/src/routes/workerTick.ts`):** Drains `events:click` and `events:conversion` when `CLICKHOUSE_URL` is set, auto-approves conversions past `hold_until`, and marks overdue `platform_invoices`.
- **Cloudflare Cron (`cloudflare/worker-cron/src/index.ts`):** Posts to `/api/v1/internal/worker-tick` with `x-internal-secret`. Cannot succeed until `api` `500` error is resolved and `CRON_SECRET` matches on both Cloudflare Worker and Vercel.

---

## 11. AI Integration Audit
- **Status:** **NOT APPLICABLE** — No AI/LLM SDKs, prompts, or inference endpoints exist in `package.json` or application services.

---

## 12. QA & Test Results
Local verification results (against local repo; local Docker Redis & local Supabase Postgres were stopped during the Vitest run):
- `npm run typecheck`: **PASSED** (0 errors across all 6 workspaces: `web`, `api`, `tracker`, `worker`, `fraud`, `shared`).
- `npm run lint`: **PASSED** after Category A fix (previously 2 `no-unused-vars` errors in `scripts/simulate.ts` and `services/api/src/traffic.test.ts`; now **0 errors, 0 warnings**).
- `npm run build`: **PASSED** across all 6 workspaces (`vite build` + `tsc`).
- `npm test` (`vitest run`, run prior to final doc edits, without local Docker/Supabase running): **15 test files | 47 tests total — 6 passed, 19 failed, 22 skipped** (failures due to `ECONNREFUSED 127.0.0.1:6379` / `127.0.0.1:54322` and `401` without local Supabase auth).

---

## 13. Discovered Bugs Register
| ID | Severity | Component | File / Endpoint | Root Cause | Fix Category |
|---|---|---|---|---|---|
| `BUG-001` | **P0** | API / Tracker | `services/api/src/lib/clients.ts`, `services/tracker/src/lib/clients.ts`, Vercel env | `ioredis` missing `.on('error')` & `lazyConnect` (tracker) + missing `REDIS_URL`/`SUPABASE_*`/`ENCRYPTION_KEY` in Vercel -> `500 FUNCTION_INVOCATION_FAILED` | **A** (client guard) + **D** (Vercel env) |
| `BUG-002` | **P0** | API / Cron | `services/api/src/routes/workerTick.ts` | `/internal/worker-tick` bypassed auth when `CRON_SECRET` & `INTERNAL_API_SECRET` were unset | **A** (Fixed locally) |
| `BUG-003` | **P1** | Web SPA | `apps/web/vercel.json`, `/login` | Missing SPA rewrite `/(.*) -> /index.html` caused `404 NOT_FOUND` on all non-root routes | **A** (Fixed locally) |
| `BUG-004` | **P1** | Vercel Routing | `vercel.json`, `/healthz` | Root `vercel.json` has no `/healthz` rewrite; hits `web` and returns `404` | **D** |
| `BUG-005` | **P1** | Database / Auth | Supabase `hizukhmlazdfqfjkoupo` | Mutable `search_path` (5 functions), `SECURITY DEFINER` RPCs executable by `anon`/`authenticated`, Leaked Password Protection disabled | **C** + **D** |
| `BUG-006` | **P2** | API Security | `services/api/src/routes/domains.ts` | `/internal/caddy-allow` trusts `req.ip` behind `trustProxy: true` | **B** |
| `BUG-007` | **P2** | API Config | `services/api/src/lib/env.ts` | `CORS_ORIGIN` falls back to `http://localhost:5173` in production if unset | **B** / **D** |
| `BUG-008` | **P2** | Lint / Tests | `scripts/simulate.ts`, `services/api/src/traffic.test.ts` | 2 ESLint `no-unused-vars` errors | **A** (Fixed locally) |
| `BUG-009` | **P3** | Database Perf | Supabase `hizukhmlazdfqfjkoupo` | 26 unindexed FKs, 3 multiple permissive RLS policies | **C** |

---

## 14. Fixes Implemented (Category A — Local Only, Not Redeployed)
1. **Created `apps/web/vercel.json`** with `rewrites: [{ "source": "/(.*)", "destination": "/index.html" }]` to resolve SPA `404` on `/login` and all app routes.
2. **Hardened Redis clients (`services/api/src/lib/clients.ts`, `services/tracker/src/lib/clients.ts`)** by adding `lazyConnect: true` (tracker) and `.on('error', ...)` handlers so Redis connection errors do not crash Node.js with unhandled EventEmitter errors.
3. **Fail-closed cron auth (`services/api/src/routes/workerTick.ts`)**: returns `503 MISCONFIGURED` in production/Vercel if neither `CRON_SECRET` nor `INTERNAL_API_SECRET` is set.
4. **Fixed ESLint errors (`scripts/simulate.ts`, `services/api/src/traffic.test.ts`)**: removed/prefixed unused variables (`npm run lint` now passes with 0 errors).

---

## 15. Fixes Awaiting Approval
- **Category C (Database Migration):** Fix `SET search_path = ''` on 5 functions, `REVOKE EXECUTE` on `custom_access_token_hook` & `rls_auto_enable` from `anon`/`authenticated`, add missing FK indexes, consolidate 3 duplicate permissive policies.
- **Category D (Production Infrastructure / Vercel / Supabase Auth):**
  1. Verify all required Vercel environment variables by name (`NODE_ENV`, `CORS_ORIGIN`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `DATABASE_URL`, `ENCRYPTION_KEY`, `REDIS_URL` (`rediss://...` from Upstash), `CRON_SECRET`, `INTERNAL_API_SECRET`).
  2. Enable **Leaked Password Protection** in Supabase Auth dashboard.
  3. Add `/healthz` rewrite in `vercel.json` (if desired) and **redeploy** the local Category A fixes to Vercel.

---

## 16. Remaining Risks
- **No ClickHouse in Production:** Analytics rollups/queries requiring ClickHouse will return errors or empty data unless ClickHouse Cloud is provisioned or Postgres-backed fallback is added.
- **Cold-Start / Serverless Limits:** Free-tier Vercel Serverless + Upstash Redis TCP (`rediss://`) connections should be monitored once `500` errors are resolved.

---

## 17. Untested and Blocked Areas
- Authenticated UI flows (`/login`, `/app/*`, `/partner/*`, `/platform/*`), dark mode / mobile 390px live browser checks, role × endpoint live matrix, and `/go-go` + `/postback` live smoke tests were **BLOCKED** by live `/login` `404` and `/api/v1/*` + `/go-go` `500`.
- Full local integration suite (`vitest run`) requires local Docker Redis + local Supabase Postgres running.

---

## 18. Final Production Readiness Scorecard

| Area | Status | Evidence |
|---|---|---|
| Frontend | **WORKING WITH ISSUES** | `/` returns `200 OK`; `/login` returns `404` live (SPA rewrite added locally in `apps/web/vercel.json`) |
| Backend | **BROKEN** | All `/api/v1/*` and `/go-go`/`/postback` return `500 FUNCTION_INVOCATION_FAILED` live |
| Database | **WORKING WITH ISSUES** | All 37 tables + RLS verified on `hizukhmlazdfqfjkoupo`; 5 mutable `search_path` + 2 `SECURITY DEFINER` RPC warnings |
| Authentication | **NOT VERIFIED** | Blocked live by `/login` `404` and `/api/v1/auth/login` `500` |
| Authorization/RBAC | **NOT VERIFIED** | Code uses central `ROLE_PERMISSIONS`; live verification blocked by `500` |
| RLS | **WORKING WITH ISSUES** | All 37 tables have `rowsecurity = true`; 3 duplicate permissive policies flagged |
| API integrations | **BROKEN** | Upstash `REDIS_URL` vs `UPSTASH_REDIS_REST_URL` mismatch risk; ClickHouse not provisioned |
| UI/UX | **WORKING WITH ISSUES** | 0 RTL directional violations, dark mode tokens verified in code; live visual blocked past `/` |
| Mobile responsiveness | **NOT VERIFIED** | Live verification blocked past `/` by `404`/`500` |
| Performance | **WORKING WITH ISSUES** | Vite chunks well-split (`vite build` 17.69s); 26 unindexed FKs in Postgres |
| Security | **WORKING WITH ISSUES** | P0 `worker-tick` unauth bug fixed locally; live Supabase Auth leaked password protection disabled |
| Infrastructure | **BROKEN** | Vercel Serverless Functions crash with `500` on every invocation |
| Deployment | **BROKEN** | Root static `/` up, API/Tracker serverless functions failing |
| Background workers | **BROKEN** | `/api/v1/internal/worker-tick` returns `500` live |
| AI integrations | **NOT APPLICABLE** | No AI/LLM integrations exist in codebase |
| Automated tests | **WORKING WITH ISSUES** | `typecheck` & `lint` & `build` pass (0 errors); `vitest` 6/47 passed without local Docker/Supabase |
| Backups and recovery | **NOT VERIFIED** | Supabase Free tier has no PITR; backup drill not executed |
