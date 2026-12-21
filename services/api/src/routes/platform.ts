import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { loadJose } from '../lib/jose.js';
import { z } from 'zod';
import { enqueueMailOutbox } from '../db/scoped.js';
import { clickhouse, pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import {
  invalidateTenantSubdomainCache,
  slugifySubdomain,
  validateSubdomainSlug,
} from '../lib/tenantHost.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const jwtSecretKey = new TextEncoder().encode(env.supabaseJwtSecret);

export interface BillingProvider {
  readonly name: string;
  createPaymentIntent(params: {
    accountId: string;
    amountMinor: number;
    currency: string;
    invoiceId?: string;
  }): Promise<{ providerRef: string; status: 'pending' | 'succeeded' }>;
}

export class StripeBillingAdapterStub implements BillingProvider {
  readonly name = 'stripe';
  async createPaymentIntent(params: {
    accountId: string;
    amountMinor: number;
    currency: string;
    invoiceId?: string;
  }) {
    return {
      providerRef: `pi_stub_${crypto.randomBytes(6).toString('hex')}_${params.accountId.slice(0, 6)}`,
      status: 'pending' as const,
    };
  }
}

const createOperatorSchema = z.object({
  name: z.string().min(2).max(100),
  brandName: z.string().min(2).max(100).optional(),
  subdomain: z.string().min(3).max(48).optional(),
  ownerName: z.string().min(2).max(100),
  ownerEmail: z.string().email(),
  ownerPassword: z.string().min(8).optional(),
  planId: z.string().uuid(),
  status: z.enum(['trial', 'active']).default('active'),
  currency: z.string().length(3).default('PKR'),
  defaultTimezone: z.string().min(2).max(80).default('America/New_York'),
});

const patchOperatorSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  brandName: z.string().min(2).max(100).optional(),
  subdomain: z.string().min(3).max(48).optional(),
  subdomainEnabled: z.boolean().optional(),
  planId: z.string().uuid().optional(),
  status: z.enum(['trial', 'active']).optional(),
});

const planSchema = z.object({
  name: z.string().min(2).max(60),
  priceMinor: z.number().int().min(0),
  currency: z.string().length(3).default('PKR'),
  monthlyClickQuota: z.number().int().min(1000),
  domainLimit: z.number().int().min(1).nullable().optional(),
  publisherLimit: z.number().int().min(1).nullable().optional(),
  aiAssistant: z.enum(['none', 'included', 'priority']).default('none'),
  quotaBehavior: z.enum(['warn', 'stop']).default('warn'),
  isActive: z.boolean().default(true),
});

async function getMonthlyClicksByAccount(): Promise<Record<string, number>> {
  const now = new Date();
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const yyyymm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const out: Record<string, number> = {};

  if (process.env.CLICKHOUSE_URL) {
    try {
      const chRes = await clickhouse.query({
        query: `SELECT account_id, sum(clicks) AS clicks
                FROM brand_analytics.stats_daily
                WHERE day >= toDate({monthStart:String})
                GROUP BY account_id`,
        query_params: { monthStart },
        format: 'JSONEachRow',
      });
      const rows = await chRes.json<{ account_id: string; clicks: string | number }>();
      for (const r of rows) {
        out[r.account_id] = Number(r.clicks ?? 0);
      }
    } catch {
      // fallback to Postgres / Redis counters
    }
  } else {
    const pgRes = await pgPool
      .query(
        `select account_id, count(*)::int as clicks
         from public.click_events
         where at >= $1::timestamptz
         group by account_id`,
        [`${monthStart}T00:00:00Z`],
      )
      .catch(() => ({ rows: [] }));
    for (const r of pgRes.rows as Array<{ account_id: string; clicks: number }>) {
      out[r.account_id] = Number(r.clicks ?? 0);
    }
  }

  // Merge with live Redis quota counters so simulator clicks appear immediately
  const acctRes = await pgPool.query(`select id from public.accounts`);
  for (const row of acctRes.rows as Array<{ id: string }>) {
    const redisVal = await redis.get(`quota:clicks:${row.id}:${yyyymm}`).catch(() => null);
    if (redisVal) {
      out[row.id] = Math.max(out[row.id] ?? 0, Number(redisVal));
    }
  }
  return out;
}

export async function platformRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/platform/subdomains/check',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req) => {
      const q = req.query as { slug?: string; excludeId?: string };
      const check = validateSubdomainSlug(q.slug ?? '');
      if (!check.valid) {
        return {
          available: false,
          normalized: check.normalized,
          reason: check.reason,
          rootDomain: env.platformRootDomain,
        };
      }

      const params: unknown[] = [check.normalized];
      let sql = `select id from public.accounts where lower(subdomain) = $1 and deleted_at is null`;
      if (q.excludeId) {
        params.push(q.excludeId);
        sql += ` and id <> $2`;
      }
      const res = await pgPool.query(`${sql} limit 1`, params);
      const available = res.rows.length === 0;
      return {
        available,
        normalized: check.normalized,
        reason: available ? undefined : 'This subdomain is already taken',
        rootDomain: env.platformRootDomain,
      };
    },
  );

  // 1. OPERATORS LIST + COMPUTED PLATFORM METRICS
  app.get(
    '/platform/operators',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req) => {
      const q = req.query as { status?: string; planId?: string; q?: string };
      const showArchived = q.status === 'archived';

      const [acctsRes, domainsRes, pubsRes, invRes, clicksByAccount] = await Promise.all([
        pgPool.query(
          `select a.*, p.name as plan_name, p.price_minor, p.currency as plan_currency,
                  p.monthly_click_quota, p.domain_limit, p.publisher_limit, p.quota_behavior
           from public.accounts a
           left join public.plans p on p.id = a.plan_id
           where ${showArchived ? 'a.deleted_at is not null' : 'a.deleted_at is null'}
           order by a.created_at desc`,
        ),
        pgPool.query(`select account_id, count(*)::int as cnt from public.domains group by account_id`),
        pgPool.query(`select account_id, count(*)::int as cnt from public.publishers group by account_id`),
        pgPool.query(
          `select account_id, id, display_code, status, due_at, amount_minor
           from public.platform_invoices
           where status in ('open', 'overdue')
           order by due_at asc`,
        ),
        getMonthlyClicksByAccount(),
      ]);

      const domainCounts = new Map<string, number>(
        domainsRes.rows.map((r: { account_id: string; cnt: number }) => [r.account_id, r.cnt]),
      );
      const pubCounts = new Map<string, number>(
        pubsRes.rows.map((r: { account_id: string; cnt: number }) => [r.account_id, r.cnt]),
      );
      const nextInvoiceMap = new Map<string, { display_code: string; status: string; due_at: string; amount_minor: number }>();
      let overdueInvoicesCount = 0;
      for (const inv of invRes.rows as Array<{
        account_id: string;
        display_code: string;
        status: string;
        due_at: string;
        amount_minor: number;
      }>) {
        if (inv.status === 'overdue') overdueInvoicesCount++;
        if (!nextInvoiceMap.has(inv.account_id)) {
          nextInvoiceMap.set(inv.account_id, inv);
        }
      }

      let mrrMinor = 0;
      let activeOperators = 0;
      let trialOperators = 0;
      let suspendedOperators = 0;

      const enriched = (acctsRes.rows as Array<Record<string, unknown>>).map((a) => {
        const id = String(a.id);
        const status = String(a.status);
        const priceMinor = Number(a.price_minor ?? 0);
        if (status === 'active') {
          activeOperators++;
          mrrMinor += priceMinor;
        } else if (status === 'trial') {
          trialOperators++;
        } else if (status === 'suspended') {
          suspendedOperators++;
        }

        const monthlyClicks = clicksByAccount[id] ?? 0;
        const quota = a.monthly_click_quota != null ? Number(a.monthly_click_quota) : null;
        const quotaPct = quota && quota > 0 ? Math.round((monthlyClicks / quota) * 100) : 0;

        return {
          id,
          displayCode: a.display_code,
          name: a.name,
          brandName: a.brand_name,
          subdomain: a.subdomain ?? null,
          subdomainEnabled: Boolean(a.subdomain_enabled ?? true),
          rootDomain: env.platformRootDomain,
          status,
          suspendedReason: a.suspended_reason ?? null,
          planId: a.plan_id,
          planName: a.plan_name ?? 'Unassigned',
          mrrMinor: priceMinor,
          currency: a.currency ?? 'PKR',
          monthlyClicks,
          monthlyClickQuota: quota,
          quotaPct,
          quotaWarning: quotaPct >= 90,
          domainsCount: domainCounts.get(id) ?? 0,
          domainLimit: a.domain_limit ?? null,
          publishersCount: pubCounts.get(id) ?? 0,
          publisherLimit: a.publisher_limit ?? null,
          nextInvoice: nextInvoiceMap.get(id) ?? null,
          createdAt: a.created_at,
        };
      });

      const filtered = enriched.filter((op) => {
        if (q.status && q.status !== 'archived' && op.status !== q.status) return false;
        if (q.planId && op.planId !== q.planId) return false;
        if (q.q) {
          const needle = q.q.toLowerCase();
          if (
            !String(op.name).toLowerCase().includes(needle) &&
            !String(op.displayCode).toLowerCase().includes(needle)
          ) {
            return false;
          }
        }
        return true;
      });

      return {
        summary: {
          mrrMinor,
          activeOperators,
          trialOperators,
          suspendedOperators,
          overdueInvoicesCount,
        },
        data: filtered,
      };
    },
  );

  app.post(
    '/platform/operators',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const parsed = createOperatorSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid operator payload', details: parsed.error.flatten() },
        });
      }
      const b = parsed.data;
      const email = b.ownerEmail.trim().toLowerCase();

      const rawSlug = b.subdomain?.trim() ? b.subdomain : slugifySubdomain(b.name);
      const subCheck = validateSubdomainSlug(rawSlug);
      if (!subCheck.valid) {
        return reply.code(400).send({
          error: { code: 'INVALID_SUBDOMAIN', message: subCheck.reason ?? 'Invalid subdomain' },
        });
      }

      const dupSub = await pgPool.query(
        `select id from public.accounts where lower(subdomain) = $1 and deleted_at is null limit 1`,
        [subCheck.normalized],
      );
      if (dupSub.rows.length > 0) {
        return reply.code(409).send({
          error: { code: 'SUBDOMAIN_TAKEN', message: `Subdomain "${subCheck.normalized}" is already taken` },
        });
      }

      const existing = await pgPool.query(`select id from public.users where email = $1`, [email]);
      if (existing.rows.length > 0) {
        return reply.code(409).send({ error: { code: 'EMAIL_EXISTS', message: 'Owner email already exists' } });
      }

      const displayCode = `TEN-${Math.floor(100 + Math.random() * 900)}${Date.now().toString().slice(-2)}`;
      const acctRes = await pgPool.query(
        `insert into public.accounts (display_code, name, brand_name, subdomain, subdomain_enabled, status, plan_id, currency, default_timezone)
         values ($1, $2, $3, $4, true, $5, $6, $7, $8)
         returning *`,
        [
          displayCode,
          b.name.trim(),
          (b.brandName ?? b.name).trim(),
          subCheck.normalized,
          b.status,
          b.planId,
          b.currency.toUpperCase(),
          b.defaultTimezone,
        ],
      );
      const acct = acctRes.rows[0];
      await invalidateTenantSubdomainCache(subCheck.normalized);

      const password = b.ownerPassword ?? crypto.randomBytes(12).toString('hex');
      const { data: authUser, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { account_id: acct.id, user_role: 'owner' },
      });
      if (authErr || !authUser.user) {
        await pgPool.query(`delete from public.accounts where id = $1`, [acct.id]);
        return reply.code(400).send({
          error: { code: 'AUTH_CREATE_FAILED', message: authErr?.message ?? 'Failed to create owner user' },
        });
      }

      const userRes = await pgPool.query(
        `insert into public.users (id, account_id, email, name, role, status)
         values ($1, $2, $3, $4, 'owner', 'active')
         returning id, email, name, role`,
        [authUser.user.id, acct.id, email, b.ownerName.trim()],
      );

      await enqueueMailOutbox({
        accountId: acct.id,
        toEmail: email,
        subject: `Welcome to Brand Analytics — ${acct.name}`,
        body: `Hello ${b.ownerName}, your workspace (${displayCode}) is ready at https://${subCheck.normalized}.${env.platformRootDomain}/login`,
        meta: { template: 'operator_welcome', subdomain: subCheck.normalized },
      });

      await redis.set(`account:status:${acct.id}`, acct.status, 'EX', 3600).catch(() => undefined);

      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.created', 'account', $4, $5::jsonb, $6)`,
        [
          acct.id,
          req.auth!.userId,
          req.auth!.role,
          String(acct.id),
          JSON.stringify({ displayCode, name: acct.name, planId: b.planId }),
          req.ip,
        ],
      );

      return reply.code(201).send({ operator: acct, owner: userRes.rows[0] });
    },
  );

  // 2. OPERATOR DETAIL, SUSPEND / REACTIVATE, LOGIN-AS, MANUAL PAYMENTS
  app.get(
    '/platform/operators/:id',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const [acctRes, usersRes, domRes, pubRes, invRes, payRes, clicksByAccount] = await Promise.all([
        pgPool.query(
          `select a.*, p.name as plan_name, p.price_minor, p.monthly_click_quota,
                  p.domain_limit, p.publisher_limit, p.ai_assistant, p.quota_behavior
           from public.accounts a
           left join public.plans p on p.id = a.plan_id
           where a.id = $1`,
          [id],
        ),
        pgPool.query(
          `select id, email, name, role, status, totp_enabled, last_active_at
           from public.users
           where account_id = $1 and role in ('owner', 'manager', 'finance')
           order by created_at asc`,
          [id],
        ),
        pgPool.query(`select count(*)::int as cnt from public.domains where account_id = $1`, [id]),
        pgPool.query(`select count(*)::int as cnt from public.publishers where account_id = $1`, [id]),
        pgPool.query(
          `select * from public.platform_invoices where account_id = $1 order by period_start desc limit 24`,
          [id],
        ),
        pgPool.query(
          `select * from public.platform_payments where account_id = $1 order by received_at desc limit 24`,
          [id],
        ),
        getMonthlyClicksByAccount(),
      ]);

      if (acctRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }
      const a = acctRes.rows[0];
      const monthlyClicks = clicksByAccount[id] ?? 0;
      const quota = a.monthly_click_quota != null ? Number(a.monthly_click_quota) : null;
      const quotaPct = quota && quota > 0 ? Math.round((monthlyClicks / quota) * 100) : 0;

      return {
        operator: {
          ...a,
          monthlyClicks,
          quotaPct,
          quotaWarning: quotaPct >= 90,
          domainsCount: domRes.rows[0].cnt,
          publishersCount: pubRes.rows[0].cnt,
        },
        users: usersRes.rows,
        invoices: invRes.rows,
        payments: payRes.rows,
      };
    },
  );

  app.patch(
    '/platform/operators/:id',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = patchOperatorSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid operator update' } });
      }
      const b = parsed.data;
      const prevRes = await pgPool.query(`select subdomain from public.accounts where id = $1 and deleted_at is null`, [id]);
      if (prevRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }
      const prevSub = prevRes.rows[0].subdomain as string | null;

      let nextSub: string | null = null;
      if (b.subdomain !== undefined) {
        const subCheck = validateSubdomainSlug(b.subdomain);
        if (!subCheck.valid) {
          return reply.code(400).send({
            error: { code: 'INVALID_SUBDOMAIN', message: subCheck.reason ?? 'Invalid subdomain' },
          });
        }
        const dupSub = await pgPool.query(
          `select id from public.accounts where lower(subdomain) = $1 and id <> $2 and deleted_at is null limit 1`,
          [subCheck.normalized, id],
        );
        if (dupSub.rows.length > 0) {
          return reply.code(409).send({
            error: { code: 'SUBDOMAIN_TAKEN', message: `Subdomain "${subCheck.normalized}" is already taken` },
          });
        }
        nextSub = subCheck.normalized;
      }

      const updated = await pgPool.query(
        `update public.accounts
         set name = coalesce($2, name),
             brand_name = coalesce($3, brand_name),
             plan_id = coalesce($4, plan_id),
             status = coalesce($5, status),
             subdomain = coalesce($6, subdomain),
             subdomain_enabled = coalesce($7, subdomain_enabled)
         where id = $1 and deleted_at is null
         returning *`,
        [
          id,
          b.name ?? null,
          b.brandName ?? null,
          b.planId ?? null,
          b.status ?? null,
          nextSub,
          b.subdomainEnabled ?? null,
        ],
      );
      if (updated.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }

      await invalidateTenantSubdomainCache(prevSub);
      await invalidateTenantSubdomainCache(updated.rows[0].subdomain);
      await redis.del(`rules:account:${id}`).catch(() => undefined);
      await redis.set(`account:status:${id}`, updated.rows[0].status, 'EX', 3600).catch(() => undefined);

      return { operator: updated.rows[0] };
    },
  );

  app.delete(
    '/platform/operators/:id',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const res = await pgPool.query(
        `update public.accounts
         set deleted_at = now(),
             status = 'suspended',
             subdomain_enabled = false,
             suspended_reason = coalesce(suspended_reason, 'Archived by platform owner'),
             suspended_at = coalesce(suspended_at, now())
         where id = $1 and deleted_at is null
         returning id, subdomain, name`,
        [id],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }
      const row = res.rows[0];
      await pgPool.query(
        `update public.sessions set revoked_at = now() where account_id = $1 and revoked_at is null`,
        [id],
      );
      await invalidateTenantSubdomainCache(row.subdomain);
      await redis.set(`account:status:${id}`, 'suspended', 'EX', 3600).catch(() => undefined);
      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.archived', 'account', $4, $5::jsonb, $6)`,
        [id, req.auth!.userId, req.auth!.role, id, JSON.stringify({ name: row.name, subdomain: row.subdomain }), req.ip],
      );
      return { ok: true, id };
    },
  );

  app.post(
    '/platform/operators/:id/restore',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const res = await pgPool.query(
        `update public.accounts
         set deleted_at = null,
             status = 'active',
             subdomain_enabled = true,
             suspended_reason = null,
             suspended_at = null
         where id = $1 and deleted_at is not null
         returning id, subdomain, name`,
        [id],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Archived operator not found' } });
      }
      const row = res.rows[0];
      await invalidateTenantSubdomainCache(row.subdomain);
      await redis.set(`account:status:${id}`, 'active', 'EX', 3600).catch(() => undefined);
      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.restored', 'account', $4, $5::jsonb, $6)`,
        [id, req.auth!.userId, req.auth!.role, id, JSON.stringify({ name: row.name, subdomain: row.subdomain }), req.ip],
      );
      return { ok: true, operator: row };
    },
  );

  app.post(
    '/platform/operators/:id/suspend',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = z.object({ reason: z.string().min(3).max(250) }).safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Suspension reason required' } });
      }

      const res = await pgPool.query(
        `update public.accounts
         set status = 'suspended',
             suspended_reason = $2,
             suspended_at = now()
         where id = $1
         returning *`,
        [id, parsed.data.reason.trim()],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }

      await invalidateTenantSubdomainCache(res.rows[0].subdomain);
      await redis.set(`account:status:${id}`, 'suspended', 'EX', 3600).catch(() => undefined);
      await redis.del(`rules:account:${id}`).catch(() => undefined);

      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.suspended', 'account', $4, $5::jsonb, $6)`,
        [id, req.auth!.userId, req.auth!.role, id, JSON.stringify({ reason: parsed.data.reason }), req.ip],
      );

      return { operator: res.rows[0] };
    },
  );

  app.post(
    '/platform/operators/:id/reactivate',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const res = await pgPool.query(
        `update public.accounts
         set status = 'active',
             suspended_reason = null,
             suspended_at = null
         where id = $1
         returning *`,
        [id],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Operator not found' } });
      }

      await invalidateTenantSubdomainCache(res.rows[0].subdomain);
      await redis.set(`account:status:${id}`, 'active', 'EX', 3600).catch(() => undefined);
      await redis.del(`rules:account:${id}`).catch(() => undefined);

      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.reactivated', 'account', $4, '{"status":"active"}'::jsonb, $5)`,
        [id, req.auth!.userId, req.auth!.role, id, req.ip],
      );

      return { operator: res.rows[0] };
    },
  );

  app.post(
    '/platform/operators/:id/login-as',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const ownerRes = await pgPool.query(
        `select id, email, name, role, account_id, totp_enabled
         from public.users
         where account_id = $1 and role = 'owner' and status = 'active'
         order by created_at asc
         limit 1`,
        [id],
      );
      if (ownerRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Active operator owner not found' } });
      }
      const owner = ownerRes.rows[0];
      const { SignJWT } = await loadJose();
      const impersonationToken = await new SignJWT({
        sub: owner.id,
        email: owner.email,
        aal: 'aal2',
        account_id: owner.account_id,
        user_role: owner.role,
        impersonated_by: req.auth!.email,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(jwtSecretKey);

      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'platform.operator.impersonated', 'user', $4, $5::jsonb, $6)`,
        [
          id,
          req.auth!.userId,
          req.auth!.role,
          owner.id,
          JSON.stringify({ ownerEmail: owner.email, impersonatedBy: req.auth!.email }),
          req.ip,
        ],
      );

      return {
        accessToken: impersonationToken,
        user: {
          id: owner.id,
          email: owner.email,
          name: owner.name,
          role: owner.role,
          accountId: owner.account_id,
          publisherId: null,
          totpEnabled: Boolean(owner.totp_enabled),
        },
        impersonatedBy: req.auth!.email,
      };
    },
  );

  app.post(
    '/platform/operators/:id/payments',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = z
        .object({
          invoiceId: z.string().uuid().optional(),
          amountMinor: z.number().int().positive(),
          currency: z.string().length(3).default('PKR'),
          method: z.enum(['bank_transfer', 'stripe', 'manual']).default('bank_transfer'),
          reference: z.string().max(120).optional(),
          notes: z.string().max(300).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payment payload' } });
      }
      const b = parsed.data;
      const inserted = await pgPool.query(
        `insert into public.platform_payments (account_id, invoice_id, amount_minor, currency, method, reference, notes)
         values ($1, $2, $3, $4, $5, $6, $7)
         returning *`,
        [id, b.invoiceId ?? null, b.amountMinor, b.currency.toUpperCase(), b.method, b.reference ?? null, b.notes ?? null],
      );

      if (b.invoiceId) {
        await pgPool.query(
          `update public.platform_invoices
           set status = 'paid', paid_at = now(), payment_method = $2, payment_reference = $3
           where id = $1 and account_id = $4`,
          [b.invoiceId, b.method, b.reference ?? null, id],
        );
      }

      return reply.code(201).send({ payment: inserted.rows[0] });
    },
  );

  // 3. PLANS
  app.get(
    '/platform/plans',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async () => {
      const res = await pgPool.query(`select * from public.plans order by price_minor asc`);
      return { data: res.rows };
    },
  );

  app.post(
    '/platform/plans',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const parsed = planSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid plan payload' } });
      }
      const b = parsed.data;
      const res = await pgPool.query(
        `insert into public.plans (name, price_minor, currency, monthly_click_quota, domain_limit, publisher_limit, ai_assistant, quota_behavior, is_active)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         returning *`,
        [
          b.name.trim(),
          b.priceMinor,
          b.currency.toUpperCase(),
          b.monthlyClickQuota,
          b.domainLimit ?? null,
          b.publisherLimit ?? null,
          b.aiAssistant,
          b.quotaBehavior,
          b.isActive,
        ],
      );
      return reply.code(201).send({ plan: res.rows[0] });
    },
  );

  app.patch(
    '/platform/plans/:id',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = planSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid plan update' } });
      }
      const b = parsed.data;
      const res = await pgPool.query(
        `update public.plans
         set name = coalesce($2, name),
             price_minor = coalesce($3, price_minor),
             currency = coalesce($4, currency),
             monthly_click_quota = coalesce($5, monthly_click_quota),
             domain_limit = case when $6::boolean then $7 else domain_limit end,
             publisher_limit = case when $8::boolean then $9 else publisher_limit end,
             ai_assistant = coalesce($10, ai_assistant),
             quota_behavior = coalesce($11, quota_behavior),
             is_active = coalesce($12, is_active)
         where id = $1
         returning *`,
        [
          id,
          b.name ?? null,
          b.priceMinor ?? null,
          b.currency ? b.currency.toUpperCase() : null,
          b.monthlyClickQuota ?? null,
          b.domainLimit !== undefined,
          b.domainLimit ?? null,
          b.publisherLimit !== undefined,
          b.publisherLimit ?? null,
          b.aiAssistant ?? null,
          b.quotaBehavior ?? null,
          b.isActive ?? null,
        ],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Plan not found' } });
      }
      return { plan: res.rows[0] };
    },
  );

  // 4. INVOICES & OVERDUE GRACE SETTINGS
  app.get(
    '/platform/invoices',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req) => {
      const q = req.query as { status?: string; q?: string };
      const [invRes, setRes] = await Promise.all([
        pgPool.query(
          `select i.*, a.name as account_name, a.display_code as account_code, p.name as plan_name
           from public.platform_invoices i
           join public.accounts a on a.id = i.account_id
           left join public.plans p on p.id = i.plan_id
           order by i.created_at desc
           limit 200`,
        ),
        pgPool.query(`select overdue_grace_days, auto_suspend_overdue from public.platform_settings where id = 1`),
      ]);

      const filtered = (invRes.rows as Array<Record<string, unknown>>).filter((inv) => {
        if (q.status && inv.status !== q.status) return false;
        if (q.q) {
          const needle = q.q.toLowerCase();
          if (
            !String(inv.display_code).toLowerCase().includes(needle) &&
            !String(inv.account_name).toLowerCase().includes(needle)
          ) {
            return false;
          }
        }
        return true;
      });

      return {
        data: filtered,
        settings: setRes.rows[0] ?? { overdue_grace_days: 7, auto_suspend_overdue: false },
      };
    },
  );

  app.patch(
    '/platform/settings',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const parsed = z
        .object({
          overdueGraceDays: z.number().int().min(1).max(60).optional(),
          autoSuspendOverdue: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid platform settings' } });
      }
      const res = await pgPool.query(
        `update public.platform_settings
         set overdue_grace_days = coalesce($1, overdue_grace_days),
             auto_suspend_overdue = coalesce($2, auto_suspend_overdue),
             updated_at = now()
         where id = 1
         returning overdue_grace_days, auto_suspend_overdue`,
        [parsed.data.overdueGraceDays ?? null, parsed.data.autoSuspendOverdue ?? null],
      );
      return { settings: res.rows[0] };
    },
  );

  app.post(
    '/platform/invoices/generate',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async () => {
      const now = new Date();
      const periodStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
      const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
      const periodEnd = nextMonth.toISOString().slice(0, 10);
      const dueAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15)).toISOString();

      const accts = await pgPool.query(
        `select a.id, a.display_code, a.plan_id, p.price_minor, p.currency
         from public.accounts a
         join public.plans p on p.id = a.plan_id
         where a.status in ('active', 'trial') and p.price_minor > 0`,
      );

      let created = 0;
      for (const a of accts.rows as Array<{
        id: string;
        display_code: string;
        plan_id: string;
        price_minor: number;
        currency: string;
      }>) {
        const invCode = `PINV-${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}-${a.display_code}`;
        const res = await pgPool.query(
          `insert into public.platform_invoices
             (display_code, account_id, plan_id, period_start, period_end, amount_minor, currency, status, due_at)
           values ($1, $2, $3, $4::date, $5::date, $6, $7, 'open', $8::timestamptz)
           on conflict (account_id, period_start) do nothing`,
          [invCode, a.id, a.plan_id, periodStart, periodEnd, a.price_minor, a.currency, dueAt],
        );
        if ((res.rowCount ?? 0) > 0) created++;
      }

      return { created, periodStart, periodEnd };
    },
  );

  app.post(
    '/platform/invoices/:id/remind',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const invRes = await pgPool.query(
        `select i.*, u.email as owner_email
         from public.platform_invoices i
         left join public.users u on u.account_id = i.account_id and u.role = 'owner' and u.status = 'active'
         where i.id = $1
         limit 1`,
        [id],
      );
      if (invRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
      }
      const inv = invRes.rows[0];
      if (inv.owner_email) {
        await enqueueMailOutbox({
          accountId: inv.account_id,
          toEmail: inv.owner_email,
          subject: `Payment reminder: Invoice ${inv.display_code}`,
          body: `Your platform invoice ${inv.display_code} for ${(inv.amount_minor / 100).toFixed(2)} ${inv.currency} is due.`,
          meta: { template: 'platform_invoice_reminder', invoiceId: inv.id },
        });
      }
      await pgPool.query(
        `update public.platform_invoices set reminder_sent_at = now() where id = $1`,
        [id],
      );
      return { ok: true };
    },
  );

  app.post(
    '/platform/invoices/:id/mark-paid',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = z
        .object({
          method: z.enum(['bank_transfer', 'stripe', 'manual']).default('bank_transfer'),
          reference: z.string().min(1).max(120),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Payment method and reference required' } });
      }

      const invRes = await pgPool.query(
        `update public.platform_invoices
         set status = 'paid',
             paid_at = now(),
             payment_method = $2,
             payment_reference = $3
         where id = $1
         returning *`,
        [id, parsed.data.method, parsed.data.reference.trim()],
      );
      if (invRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } });
      }
      const inv = invRes.rows[0];
      await pgPool.query(
        `insert into public.platform_payments (account_id, invoice_id, amount_minor, currency, method, reference)
         values ($1, $2, $3, $4, $5, $6)`,
        [inv.account_id, inv.id, inv.amount_minor, inv.currency, parsed.data.method, parsed.data.reference.trim()],
      );

      return { invoice: inv };
    },
  );

  app.get(
    '/platform/invoices/export',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (_req, reply) => {
      const res = await pgPool.query(
        `select i.display_code, a.name as account_name, i.period_start, i.period_end,
                i.amount_minor, i.currency, i.status, i.due_at, i.paid_at, i.payment_method, i.payment_reference
         from public.platform_invoices i
         join public.accounts a on a.id = i.account_id
         order by i.created_at desc`,
      );
      const header = 'display_code,account_name,period_start,period_end,amount_minor,currency,status,due_at,paid_at,payment_method,payment_reference';
      const lines = (res.rows as Array<Record<string, unknown>>).map((r) =>
        [
          r.display_code,
          `"${String(r.account_name ?? '').replace(/"/g, '""')}"`,
          r.period_start,
          r.period_end,
          r.amount_minor,
          r.currency,
          r.status,
          r.due_at,
          r.paid_at ?? '',
          r.payment_method ?? '',
          r.payment_reference ?? '',
        ].join(','),
      );
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="platform-invoices.csv"')
        .send([header, ...lines].join('\n'));
    },
  );

  app.post(
    '/platform/invoices/auto-suspend-overdue',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async (req, reply) => {
      const parsed = z.object({ confirm: z.boolean() }).safeParse(req.body);
      if (!parsed.success || !parsed.data.confirm) {
        return reply.code(400).send({ error: { code: 'CONFIRM_REQUIRED', message: 'Confirmation required' } });
      }
      const setRes = await pgPool.query(`select overdue_grace_days from public.platform_settings where id = 1`);
      const graceDays = Number(setRes.rows[0]?.overdue_grace_days ?? 7);

      const overdueAccts = await pgPool.query(
        `select distinct i.account_id
         from public.platform_invoices i
         join public.accounts a on a.id = i.account_id
         where i.status = 'overdue'
           and a.status <> 'suspended'
           and i.due_at < now() - ($1 || ' days')::interval`,
        [graceDays],
      );

      for (const row of overdueAccts.rows as Array<{ account_id: string }>) {
        await pgPool.query(
          `update public.accounts
           set status = 'suspended',
               suspended_reason = 'Overdue platform invoice past grace period',
               suspended_at = now()
           where id = $1`,
          [row.account_id],
        );
        await redis.set(`account:status:${row.account_id}`, 'suspended', 'EX', 3600).catch(() => undefined);
        await redis.del(`rules:account:${row.account_id}`).catch(() => undefined);
      }

      return { suspendedCount: overdueAccts.rows.length };
    },
  );

  // 5. OPERATOR SELF-SERVICE PLAN & BILLING VIEW
  app.get(
    '/settings/plan',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req, reply) => {
      const accountId = req.auth!.accountId;
      if (!accountId) return reply.code(400).send({ error: { code: 'NO_ACCOUNT', message: 'No account context' } });

      const [acctRes, domRes, pubRes, invRes, clicksByAccount] = await Promise.all([
        pgPool.query(
          `select a.id, a.status, a.suspended_reason, p.name as plan_name, p.price_minor, p.currency,
                  p.monthly_click_quota, p.domain_limit, p.publisher_limit, p.ai_assistant, p.quota_behavior
           from public.accounts a
           left join public.plans p on p.id = a.plan_id
           where a.id = $1`,
          [accountId],
        ),
        pgPool.query(`select count(*)::int as cnt from public.domains where account_id = $1`, [accountId]),
        pgPool.query(`select count(*)::int as cnt from public.publishers where account_id = $1`, [accountId]),
        pgPool.query(
          `select id, display_code, period_start, period_end, amount_minor, currency, status, due_at, paid_at
           from public.platform_invoices
           where account_id = $1
           order by period_start desc
           limit 12`,
          [accountId],
        ),
        getMonthlyClicksByAccount(),
      ]);

      const a = acctRes.rows[0];
      const monthlyClicks = clicksByAccount[accountId] ?? 0;
      const quota = a.monthly_click_quota != null ? Number(a.monthly_click_quota) : null;
      const quotaPct = quota && quota > 0 ? Math.round((monthlyClicks / quota) * 100) : 0;

      return {
        plan: {
          name: a.plan_name ?? 'Custom',
          priceMinor: Number(a.price_minor ?? 0),
          currency: a.currency ?? 'PKR',
          monthlyClickQuota: quota,
          monthlyClicks,
          quotaPct,
          quotaWarning: quotaPct >= 90,
          quotaBehavior: a.quota_behavior ?? 'warn',
          domainLimit: a.domain_limit ?? null,
          domainsCount: domRes.rows[0].cnt,
          publisherLimit: a.publisher_limit ?? null,
          publishersCount: pubRes.rows[0].cnt,
          aiAssistant: a.ai_assistant ?? 'none',
        },
        invoices: invRes.rows,
      };
    },
  );

  app.get(
    '/platform/analytics',
    { preHandler: [requireAuth, requirePermission('platform:manage')] },
    async () => {
      const [countsRes, convRes, clicksByAccount, auditRes] = await Promise.all([
        pgPool.query(`
          select
            (select count(*)::int from public.accounts where deleted_at is null) as total_agencies,
            (select count(*)::int from public.accounts where deleted_at is not null) as archived_agencies,
            (select count(*)::int from public.users) as total_users,
            (select count(*)::int from public.offers) as total_offers,
            (select count(*)::int from public.publishers) as total_publishers,
            (select count(*)::int from public.domains) as total_domains
        `),
        pgPool.query(`
          select
            count(*)::int as total_conversions,
            count(*) filter (where status = 'approved')::int as approved_conversions,
            coalesce(sum(revenue_minor) filter (where status = 'approved'), 0)::bigint as total_revenue_minor,
            coalesce(sum(payout_minor) filter (where status = 'approved'), 0)::bigint as total_payout_minor
          from public.conversions
        `),
        getMonthlyClicksByAccount(),
        pgPool.query(`
          select l.id, l.action, l.entity_type, l.entity_id, l.actor_role, l.ip, l.created_at,
                 a.name as account_name, a.display_code as account_code
          from public.audit_logs l
          left join public.accounts a on a.id = l.account_id
          order by l.created_at desc
          limit 50
        `),
      ]);

      const totalMonthlyClicks = Object.values(clicksByAccount).reduce((s, n) => s + Number(n || 0), 0);
      const c = countsRes.rows[0] ?? {};
      const cv = convRes.rows[0] ?? {};

      return {
        totals: {
          totalAgencies: Number(c.total_agencies ?? 0),
          archivedAgencies: Number(c.archived_agencies ?? 0),
          totalUsers: Number(c.total_users ?? 0),
          totalOffers: Number(c.total_offers ?? 0),
          totalPublishers: Number(c.total_publishers ?? 0),
          totalDomains: Number(c.total_domains ?? 0),
          monthlyClicks: totalMonthlyClicks,
          totalConversions: Number(cv.total_conversions ?? 0),
          approvedConversions: Number(cv.approved_conversions ?? 0),
          totalRevenueMinor: Number(cv.total_revenue_minor ?? 0),
          totalPayoutMinor: Number(cv.total_payout_minor ?? 0),
        },
        auditLogs: auditRes.rows,
      };
    },
  );
}
