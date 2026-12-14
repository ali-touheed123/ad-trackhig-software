# Brand Analytics — Production Deployment Guide

## 1. Architecture & Dockerfiles
Each service has a dedicated multi-stage production Dockerfile:
- Web UI (`apps/web/Dockerfile`): builds static Vite bundle and serves via Nginx on port `80`.
- Control-plane API (`services/api/Dockerfile`): Node 22 Alpine running `node services/api/dist/index.js` on port `4000`.
- Tracking Engine (`services/tracker/Dockerfile`): Node 22 Alpine running `node services/tracker/dist/index.js` on port `4100` (deploy **minimum 2 replicas** behind load balancer / Caddy).
- Background Worker (`services/worker/Dockerfile`): Node 22 Alpine running `node services/worker/dist/index.js`.

Recommended deployment target: **Managed VM / Docker Compose (`docker-compose.prod.yml`)** or **Cloud Run / Fly.io** with managed Supabase Cloud, ClickHouse Cloud, and Redis (AOF).

## 2. Managed Data Plane Setup
1. **Supabase Cloud (Control Plane):**
   - Push migrations: `npx supabase db push`
   - Verify RLS is enabled on every tenant table and `custom_access_token_hook` is enabled under Auth Hooks.
   - Enable TOTP MFA in Supabase Auth settings and confirm the `brand-logos` Storage bucket is created.
   - Enable Point-in-Time Recovery (PITR) daily backups.
2. **ClickHouse Cloud (Analytics Plane):**
   - Run `db/clickhouse/migrations/0001..0004` against ClickHouse Cloud.
   - Create a dedicated `brand_app` user scoped to `brand_analytics.*`.
   - Confirm 13-month TTL on `click_events` and backups enabled.
3. **Managed Redis:**
   - Enable **AOF persistence (`appendonly yes`, `appendfsync everysec`)** so `events:click`, `events:conversion`, and `click:{id}` 30d contexts survive restarts.

## 3. Caddy Automatic TLS & Tracker Scaling
- `deploy/Caddyfile` routes custom tracking domains using `on_demand_tls` with `ask http://api:4000/api/v1/internal/caddy-allow`.
- Set `INTERNAL_API_SECRET` on both Caddy (header `X-Internal-Secret`) and `services/api`.
- Run at least **2 replicas** of `services/tracker` behind Caddy / load balancer.

## 4. Required Production Secrets & Environment Variables
- `NODE_ENV=production`
- `CORS_ORIGIN=https://app.yourdomain.com`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`
- `DATABASE_URL`
- `ENCRYPTION_KEY` (64-char hex AES-256-GCM key)
- `INTERNAL_API_SECRET`
- `REDIS_URL`
- `CLICKHOUSE_URL`, `CLICKHOUSE_DATABASE`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`
- `TRACKER_PUBLIC_IP`, `TRACKER_CNAME`

## 5. Worker Schedules & Monitoring
- `services/worker` continuously drains `events:click` and `events:conversion`, and every 60s runs `runAutoApprovalOnce`, `runAutomationsTick`, and `runMonthlyBillingTick` (guarded by Redis `SET NX EX` locks).
- **Health endpoint:** `GET /api/v1/admin/health` (for `owner`) reports Postgres/ClickHouse/Redis status, Redis stream lag (`eventsClick`, `eventsConversion`), DLQ depth (`clickDlq`, `conversionDlq`), and recent `automation_runs`.
- **Alerts to configure:** `events:click` lag > 5,000, any DLQ > 0, API/Tracker 5xx rate > 1%, postback failure spike.

## 6. Backup/Restore Drill & Launch Checklist
- Quarterly drill: restore latest Supabase PITR snapshot + ClickHouse backup to staging, run `npm run doctor` and `npm test`.
- Pre-launch: `NODE_ENV=production` secret check passes, Caddy `on_demand_tls` verified with a test domain, tracker `/healthz` green on both replicas, and `npm test` (`15/15` suites) passing.

## Vercel Services + Upstash + Supabase Cloud Notes (2026-12-15 Audit)
- `apps/web/vercel.json` is required for Vite SPA fallback (`/(.*) -> /index.html`).
- `services/api` and `services/tracker` use `ioredis` with `REDIS_URL` (`rediss://...` for Upstash TLS), not `UPSTASH_REDIS_REST_URL`.
- `CRON_SECRET` or `INTERNAL_API_SECRET` must be set in Vercel for `/api/v1/internal/worker-tick` (fails closed with `503` in production if missing).
