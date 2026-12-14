# Brand Analytics — Phase 13 Security Review

## Scope
Audited all routes in `services/api/src/routes/*.ts` and `services/tracker/src/routes/*.ts`, middleware (`services/api/src/middleware/auth.ts`), ClickHouse queries (`services/api/src/services/stats.ts`, `traffic.ts`), and Postgres migrations (`db/supabase/migrations/*.sql`).

## Controls Verified
- **AuthN / AuthZ:** All `/api/v1` endpoints (excluding `/auth/login`, `/auth/forgot`, `/auth/accept-invite`, `/public/applications`, `/internal/caddy-allow`) enforce `requireAuth` + `requirePermission` via the central `ROLE_PERMISSIONS` map (`packages/shared/src/roles.ts`).
- **Tenant Scoping & IDOR:** Every `:id` query in `networks`, `domains`, `offers`, `publishers`, `applications`, `traffic`, `reports`, `finance`, `automations`, `settings`, and `webhooksAndKeys` filters by `account_id = auth.accountId`.
- **ClickHouse Scoping:** All tenant analytics queries in `stats.ts` and `traffic.ts` filter by `account_id = {accountId:String}` with whitelisted `ALLOWED_DIMENSIONS` and `ALLOWED_METRICS`.
- **Open Redirect Prevention:** `services/tracker/src/routes/click.ts` derives redirect destinations strictly from stored offer URLs (`defaultUrl`, `deviceUrls`, `landingPages`, `fallbackUrl`) and HTML-escapes the bounce `<meta>` tag.
- **Tracker Isolation:** `services/tracker` has zero panel session auth and zero Supabase calls on the hot path.

## Findings Fixed in Phase 13
1. **[CRITICAL] API Key Scope Escalation:** Restricted `createApiKeySchema.scopes` in `services/api/src/routes/webhooksAndKeys.ts` to tenant-safe `PERMISSIONS` (excluding `platform:manage` and `*`), and blocked API keys in `requireRole` and `requirePermission('platform:manage')` (`services/api/src/middleware/auth.ts`).
2. **[CRITICAL] Production Secret Fallback Guards:** `services/api/src/lib/env.ts` and `services/api/src/lib/crypto.ts` now throw at startup in `NODE_ENV=production` if `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, or `ENCRYPTION_KEY` is missing or uses a dev default.
3. **[HIGH] Plaintext Token/PII Logging:** Removed `email`, `link`, and `inviteLink` from `req.log.info` in `services/api/src/routes/auth.ts` and `services/api/src/routes/applications.ts`.
4. **[HIGH] SSRF Hardening (Webhooks & Postbacks):** Added DNS resolution checks (`assertSafeWebhookUrl` with `dns.lookup`) and `redirect: 'error'` on `fetch()` in `services/api/src/lib/security.ts` and `webhooksAndKeys.ts`; added `redirect: 'error'` and CGNAT `100.64.0.0/10` blocking in `services/tracker/src/lib/postbackForward.ts`.
5. **[HIGH] Internal Caddy Endpoint Guard:** Restricted `/api/v1/internal/caddy-allow` in `services/api/src/routes/domains.ts` to internal/loopback IPs or `X-Internal-Secret`.
6. **[HIGH] Security Headers, Rate Limits & Proxy Trust:** Registered `@fastify/helmet` and explicit `bodyLimit` on both `services/api` (`trustProxy: true`, `1 MiB`) and `services/tracker` (`64 KiB`, `@fastify/rate-limit` 600/min).

## Live Production Audit Findings (2026-12-15)
- **P0 Fixed Locally (`services/api/src/routes/workerTick.ts`):** `/api/v1/internal/worker-tick` now fails closed (`503`) in production if `CRON_SECRET` and `INTERNAL_API_SECRET` are unset.
- **P1 Open (Supabase Advisors on `hizukhmlazdfqfjkoupo`):** 5 functions with mutable `search_path`, `custom_access_token_hook` & `rls_auto_enable` executable by `anon`/`authenticated`, and Leaked Password Protection disabled in Supabase Auth.
- **P2 Open:** `/internal/caddy-allow` IP check under `trustProxy: true`; `CORS_ORIGIN` dev fallback; `sessionStorage` token storage.
