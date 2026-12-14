import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PERMISSIONS } from '@brand-analytics/shared';
import { pgPool } from '../lib/clients.js';
import { assertSafeWebhookUrl, sha256Hex, signWebhookPayload } from '../lib/security.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const TENANT_API_SCOPES = PERMISSIONS.filter((p) => p !== 'platform:manage') as [
  string,
  ...string[],
];

const WEBHOOK_EVENTS = [
  'click.blocked',
  'conversion.created',
  'conversion.approved',
  'conversion.rejected',
  'offer.capped',
  'payout.paid',
] as const;

const createWebhookSchema = z.object({
  name: z.string().min(2).max(80),
  url: z.string().url(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
});

const patchWebhookSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  url: z.string().url().optional(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional(),
  status: z.enum(['active', 'paused']).optional(),
});

const createApiKeySchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.enum(TENANT_API_SCOPES)).min(1),
  rateLimitPerMin: z.number().int().min(10).max(5000).optional(),
});

async function deliverWebhook(
  accountId: string,
  webhook: { id: string; url: string; secret: string },
  eventType: string,
  payload: Record<string, unknown>,
  attempts = 1,
) {
  if (!(await assertSafeWebhookUrl(webhook.url))) {
    const failedRes = await pgPool.query(
      `insert into public.webhook_deliveries (account_id, webhook_id, event_type, payload, status, http_status, response_body, attempts)
       values ($1, $2, $3, $4::jsonb, 'failed', 0, 'Blocked unsafe webhook URL', $5)
       returning *`,
      [accountId, webhook.id, eventType, JSON.stringify(payload), attempts],
    );
    return failedRes.rows[0];
  }

  const rawBody = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signWebhookPayload(webhook.secret, timestamp, rawBody);

  let status: 'delivered' | 'failed' = 'failed';
  let httpStatus = 0;
  let responseBody = '';

  try {
    const res = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Brand-Event': eventType,
        'X-Brand-Timestamp': timestamp,
        'X-Brand-Signature': signature,
      },
      body: rawBody,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    httpStatus = res.status;
    responseBody = (await res.text()).slice(0, 500);
    status = res.ok ? 'delivered' : 'failed';
  } catch (err) {
    responseBody = err instanceof Error ? err.message : 'Request failed';
  }

  const saved = await pgPool.query(
    `insert into public.webhook_deliveries (account_id, webhook_id, event_type, payload, status, http_status, response_body, attempts)
     values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)
     returning *`,
    [accountId, webhook.id, eventType, rawBody, status, httpStatus, responseBody, attempts],
  );
  return saved.rows[0];
}

export async function webhooksAndKeysRoutes(app: FastifyInstance): Promise<void> {
  // WEBHOOKS
  app.get(
    '/settings/webhooks',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `select id, name, url, events, status, created_at, updated_at,
                concat('whsec_••••', right(secret, 4)) as secret_masked
         from public.webhooks
         where account_id = $1
         order by created_at desc`,
        [accountId],
      );
      return { data: res.rows };
    },
  );

  app.post(
    '/settings/webhooks',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const parsed = createWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid webhook payload', details: parsed.error.flatten() } });
      }
      if (!(await assertSafeWebhookUrl(parsed.data.url))) {
        return reply.code(400).send({
          error: { code: 'UNSAFE_URL', message: 'Webhook URL must not target private or local network addresses' },
        });
      }

      const accountId = req.auth!.accountId!;
      const secret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
      const inserted = await pgPool.query(
        `insert into public.webhooks (account_id, name, url, events, secret)
         values ($1, $2, $3, $4, $5)
         returning id, name, url, events, status, created_at`,
        [accountId, parsed.data.name.trim(), parsed.data.url.trim(), parsed.data.events, secret],
      );

      return reply.code(201).send({
        webhook: { ...inserted.rows[0], secret },
      });
    },
  );

  app.patch(
    '/settings/webhooks/:id',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = patchWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid webhook update' } });
      }
      if (parsed.data.url && !(await assertSafeWebhookUrl(parsed.data.url))) {
        return reply.code(400).send({ error: { code: 'UNSAFE_URL', message: 'Unsafe webhook URL' } });
      }

      const updated = await pgPool.query(
        `update public.webhooks
         set name = coalesce($3, name),
             url = coalesce($4, url),
             events = coalesce($5, events),
             status = coalesce($6, status)
         where id = $1 and account_id = $2
         returning id, name, url, events, status, updated_at`,
        [
          id,
          req.auth!.accountId!,
          parsed.data.name ?? null,
          parsed.data.url ?? null,
          parsed.data.events ?? null,
          parsed.data.status ?? null,
        ],
      );
      if (updated.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Webhook not found' } });
      }
      return { webhook: updated.rows[0] };
    },
  );

  app.delete(
    '/settings/webhooks/:id',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req) => {
      const { id } = req.params as { id: string };
      await pgPool.query(`delete from public.webhooks where id = $1 and account_id = $2`, [
        id,
        req.auth!.accountId!,
      ]);
      return { ok: true };
    },
  );

  app.get(
    '/settings/webhooks/:id/deliveries',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const { id } = req.params as { id: string };
      const res = await pgPool.query(
        `select id, event_type, status, http_status, response_body, attempts, created_at
         from public.webhook_deliveries
         where account_id = $1 and webhook_id = $2
         order by created_at desc
         limit 50`,
        [req.auth!.accountId!, id],
      );
      return { data: res.rows };
    },
  );

  app.post(
    '/settings/webhooks/:id/test',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const accountId = req.auth!.accountId!;
      const whRes = await pgPool.query(
        `select id, url, secret from public.webhooks where id = $1 and account_id = $2`,
        [id, accountId],
      );
      if (whRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Webhook not found' } });
      }
      const delivery = await deliverWebhook(accountId, whRes.rows[0], 'webhook.test', {
        event: 'webhook.test',
        accountId,
        sentAt: new Date().toISOString(),
      });
      return { delivery };
    },
  );

  app.post(
    '/settings/webhooks/:id/deliveries/:deliveryId/retry',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const { id, deliveryId } = req.params as { id: string; deliveryId: string };
      const accountId = req.auth!.accountId!;
      const [whRes, delRes] = await Promise.all([
        pgPool.query(`select id, url, secret from public.webhooks where id = $1 and account_id = $2`, [id, accountId]),
        pgPool.query(
          `select event_type, payload, attempts from public.webhook_deliveries where id = $1 and webhook_id = $2 and account_id = $3`,
          [deliveryId, id, accountId],
        ),
      ]);
      if (whRes.rows.length === 0 || delRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Webhook delivery not found' } });
      }
      const prev = delRes.rows[0];
      const delivery = await deliverWebhook(
        accountId,
        whRes.rows[0],
        prev.event_type,
        prev.payload,
        Number(prev.attempts) + 1,
      );
      return { delivery };
    },
  );

  // API KEYS
  app.get(
    '/settings/api-keys',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const res = await pgPool.query(
        `select id, name, key_prefix, scopes, rate_limit_per_min, last_used_at, revoked_at, created_at
         from public.api_keys
         where account_id = $1
         order by created_at desc`,
        [req.auth!.accountId!],
      );
      return { data: res.rows };
    },
  );

  app.post(
    '/settings/api-keys',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const parsed = createApiKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid API key payload' } });
      }
      const accountId = req.auth!.accountId!;
      const rawKey = `ba_live_${crypto.randomBytes(24).toString('hex')}`;
      const keyPrefix = rawKey.slice(0, 14);
      const keyHash = sha256Hex(rawKey);

      const inserted = await pgPool.query(
        `insert into public.api_keys (account_id, created_by, name, key_prefix, key_hash, scopes, rate_limit_per_min)
         values ($1, $2, $3, $4, $5, $6, $7)
         returning id, name, key_prefix, scopes, rate_limit_per_min, created_at`,
        [
          accountId,
          req.auth!.userId,
          parsed.data.name.trim(),
          keyPrefix,
          keyHash,
          parsed.data.scopes,
          parsed.data.rateLimitPerMin ?? 60,
        ],
      );

      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'settings.api_key.created', 'api_key', $4, $5::jsonb, $6)`,
        [
          accountId,
          req.auth!.userId,
          req.auth!.role,
          inserted.rows[0].id,
          JSON.stringify({ name: parsed.data.name, scopes: parsed.data.scopes, keyPrefix }),
          req.ip,
        ],
      );

      return reply.code(201).send({
        apiKey: inserted.rows[0],
        rawKey,
      });
    },
  );

  app.delete(
    '/settings/api-keys/:id',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `update public.api_keys set revoked_at = now()
         where id = $1 and account_id = $2 and revoked_at is null
         returning id, name, revoked_at`,
        [id, accountId],
      );
      if (res.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'API key not found or already revoked' } });
      }
      await pgPool.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
         values ($1, $2, $3, 'settings.api_key.revoked', 'api_key', $4, $5::jsonb, $6)`,
        [accountId, req.auth!.userId, req.auth!.role, id, JSON.stringify({ revokedAt: res.rows[0].revoked_at }), req.ip],
      );
      return { ok: true, revokedAt: res.rows[0].revoked_at };
    },
  );
}
