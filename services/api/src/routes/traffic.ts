import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { clickhouse, pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  pending: ['approved', 'rejected'],
  approved: ['reversed'],
  rejected: [],
  reversed: [],
};

const bulkConversionSchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
  action: z.enum(['approve', 'reject', 'reverse']),
  reasonCode: z.string().min(1).max(120),
});

const manualConvertSchema = z.object({
  payoutMinor: z.number().int().min(0).optional(),
  revenueMinor: z.number().int().min(0).optional(),
  reasonCode: z.string().max(120).optional(),
});

export async function trafficRoutes(app: FastifyInstance) {
  // 1. Clicks log (ClickHouse, always scoped by account_id)
  app.get(
    '/clicks',
    { preHandler: [requireAuth, requirePermission('traffic:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }
      const q = req.query as {
        pageSize?: string;
        cursor?: string;
        status?: string;
        publisherId?: string;
        offerId?: string;
        networkId?: string;
        country?: string;
        device?: string;
        fraudMin?: string;
        fraudMax?: string;
        sub?: string;
        clickId?: string;
        ip?: string;
        from?: string;
        to?: string;
      };
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));
      const conditions = ['account_id = {accountId:String}'];
      const params: Record<string, unknown> = { accountId: auth.accountId, limit: pageSize + 1 };

      if (q.status) {
        conditions.push('status = {status:String}');
        params.status = q.status;
      }
      if (q.publisherId) {
        conditions.push('publisher_id = {publisherId:String}');
        params.publisherId = q.publisherId;
      }
      if (q.offerId) {
        conditions.push('offer_id = {offerId:String}');
        params.offerId = q.offerId;
      }
      if (q.networkId) {
        conditions.push('network_id = {networkId:String}');
        params.networkId = q.networkId;
      }
      if (q.country) {
        conditions.push('country = {country:String}');
        params.country = q.country.toUpperCase();
      }
      if (q.device) {
        conditions.push('device = {device:String}');
        params.device = q.device;
      }
      if (q.fraudMin) {
        conditions.push('fraud_score >= {fraudMin:Float32}');
        params.fraudMin = Number(q.fraudMin);
      }
      if (q.fraudMax) {
        conditions.push('fraud_score <= {fraudMax:Float32}');
        params.fraudMax = Number(q.fraudMax);
      }
      if (q.clickId) {
        conditions.push('click_id = {clickId:String}');
        params.clickId = q.clickId;
      }
      if (q.ip) {
        conditions.push('ip = toIPv6({ip:String})');
        params.ip = q.ip;
      }
      if (q.sub) {
        conditions.push('(sub1 = {sub:String} OR sub2 = {sub:String} OR sub3 = {sub:String})');
        params.sub = q.sub;
      }
      if (q.from) {
        conditions.push('at >= parseDateTime64BestEffort({from:String})');
        params.from = q.from;
      }
      if (q.to) {
        conditions.push('at <= parseDateTime64BestEffort({to:String})');
        params.to = `${q.to}T23:59:59.999Z`;
      }
      if (q.cursor) {
        conditions.push('at < parseDateTime64BestEffort({cursor:String})');
        params.cursor = q.cursor;
      }

      const sql = `
        SELECT account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, domain_id,
               at, toString(ip) AS ip, country, state, toString(device) AS device, os, browser,
               referrer, sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons,
               toString(status) AS status, destination_host
        FROM brand_analytics.click_events
        WHERE ${conditions.join(' AND ')}
        ORDER BY at DESC
        LIMIT {limit:UInt32}
      `;

      let rows: Record<string, unknown>[] = [];
      if (process.env.CLICKHOUSE_URL) {
        try {
          const res = await clickhouse.query({ query: sql, query_params: params, format: 'JSONEachRow' });
          rows = await res.json<Record<string, unknown>>();
        } catch {
          // fall back to Postgres
        }
      }
      if (rows.length === 0 && !process.env.CLICKHOUSE_URL) {
        const pgConds = ['account_id = $1'];
        const pgParams: unknown[] = [auth.accountId];
        const addPg = (clause: string, val: unknown) => {
          pgParams.push(val);
          pgConds.push(clause.replace('?', `$${pgParams.length}`));
        };
        if (q.status) addPg('status = ?', q.status);
        if (q.publisherId) addPg('publisher_id = ?::uuid', q.publisherId);
        if (q.offerId) addPg('offer_id = ?::uuid', q.offerId);
        if (q.networkId) addPg('network_id = ?', q.networkId);
        if (q.country) addPg('country = ?', q.country.toUpperCase());
        if (q.device) addPg('device = ?', q.device);
        if (q.fraudMin) addPg('fraud_score >= ?::real', Number(q.fraudMin));
        if (q.fraudMax) addPg('fraud_score <= ?::real', Number(q.fraudMax));
        if (q.clickId) addPg('click_id = ?', q.clickId);
        if (q.ip) addPg('ip = ?', q.ip);
        if (q.sub) {
          pgParams.push(q.sub);
          const idx = pgParams.length;
          pgConds.push(`(sub1 = $${idx} or sub2 = $${idx} or sub3 = $${idx})`);
        }
        if (q.from) addPg('at >= ?::timestamptz', q.from);
        if (q.to) addPg('at <= ?::timestamptz', `${q.to}T23:59:59.999Z`);
        if (q.cursor) addPg('at < ?::timestamptz', q.cursor);
        pgParams.push(pageSize + 1);
        const pgRes = await pgPool
          .query(
            `select account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, domain_id,
                    at, ip, country, state, device, os, browser, referrer,
                    sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons, status, destination_host
             from public.click_events
             where ${pgConds.join(' and ')}
             order by at desc
             limit $${pgParams.length}`,
            pgParams,
          )
          .catch(() => ({ rows: [] }));
        rows = pgRes.rows;
      }
      const hasMore = rows.length > pageSize;
      const items = hasMore ? rows.slice(0, pageSize) : rows;
      const nextCursor = hasMore ? String(items[items.length - 1]?.at ?? '') : null;

      return { data: items, nextCursor, pageSize };
    },
  );

  // 2. Live SSE stream scoped to accountId via Redis pub/sub live:{account_id}
  app.get(
    '/clicks/stream',
    { preHandler: [requireAuth, requirePermission('traffic:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);

      const sub = new Redis(env.redisUrl);
      const channel = `live:${auth.accountId}`;
      await sub.subscribe(channel);

      sub.on('message', (_ch, msg) => {
        reply.raw.write(`event: clicks\ndata: ${msg}\n\n`);
      });

      const hb = setInterval(() => {
        reply.raw.write(': heartbeat\n\n');
      }, 15_000);

      req.raw.on('close', () => {
        clearInterval(hb);
        void sub.unsubscribe(channel).finally(() => sub.disconnect());
      });
    },
  );

  // 3. Publisher activity tab (online if lastActiveAt < 5 min)
  app.get(
    '/traffic/publisher-activity',
    { preHandler: [requireAuth, requirePermission('traffic:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });

      const { data, error } = await supabaseAdmin
        .from('publishers')
        .select('id, display_code, name, company, status, last_active_at')
        .eq('account_id', auth.accountId)
        .order('last_active_at', { ascending: false, nullsFirst: false })
        .limit(100);
      if (error) throw error;

      const fiveMinAgo = Date.now() - 5 * 60 * 1000;
      return {
        data: (data ?? []).map((p) => ({
          ...p,
          online: p.last_active_at ? new Date(p.last_active_at).getTime() >= fiveMinAgo : false,
        })),
      };
    },
  );

  // 4. Conversion review queue (Postgres)
  app.get(
    '/conversions',
    { preHandler: [requireAuth, requirePermission('conversions:review')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });

      const q = req.query as {
        page?: string;
        pageSize?: string;
        status?: string;
        fraudBucket?: string;
        publisherId?: string;
        offerId?: string;
        networkId?: string;
        q?: string;
      };
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));

      const [allC, pendC, appC, rejC, revC] = await Promise.all([
        supabaseAdmin.from('conversions').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId),
        supabaseAdmin.from('conversions').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'pending'),
        supabaseAdmin.from('conversions').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'approved'),
        supabaseAdmin.from('conversions').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'rejected'),
        supabaseAdmin.from('conversions').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'reversed'),
      ]);

      let query = supabaseAdmin
        .from('conversions')
        .select('*, offers(name, display_code), publishers(name, display_code)', { count: 'exact' })
        .eq('account_id', auth.accountId)
        .order('at', { ascending: false });

      if (q.status && q.status !== 'all') query = query.eq('status', q.status);
      if (q.publisherId) query = query.eq('publisher_id', q.publisherId);
      if (q.offerId) query = query.eq('offer_id', q.offerId);
      if (q.networkId) query = query.eq('network_id', q.networkId);
      if (q.fraudBucket === 'high') query = query.gte('fraud_score', 0.7);
      else if (q.fraudBucket === 'medium') query = query.gte('fraud_score', 0.3).lt('fraud_score', 0.7);
      else if (q.fraudBucket === 'low') query = query.lt('fraud_score', 0.3);
      if (q.q) query = query.or(`click_id.ilike.%${q.q}%,txn_id.ilike.%${q.q}%`);

      const from = (page - 1) * pageSize;
      const { data, error, count } = await query.range(from, from + pageSize - 1);
      if (error) throw error;

      return {
        data: data ?? [],
        tabCounts: {
          all: allC.count ?? 0,
          pending: pendC.count ?? 0,
          approved: appC.count ?? 0,
          rejected: rejC.count ?? 0,
          reversed: revC.count ?? 0,
        },
        page,
        pageSize,
        total: count ?? 0,
      };
    },
  );

  // 5. Conversion click-to-conversion timeline
  app.get(
    '/conversions/:id/timeline',
    { preHandler: [requireAuth, requirePermission('conversions:review')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: conv } = await supabaseAdmin
        .from('conversions')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!conv) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Conversion not found' } });

      let clickRow: Record<string, unknown> | null = null;
      if (process.env.CLICKHOUSE_URL) {
        try {
          const res = await clickhouse.query({
            query: `SELECT at, toString(ip) AS ip, toString(device) AS device, country, destination_host
                    FROM brand_analytics.click_events
                    WHERE account_id = {accountId:String} AND click_id = {clickId:String}
                    LIMIT 1`,
            query_params: { accountId: auth.accountId!, clickId: conv.click_id },
            format: 'JSONEachRow',
          });
          const rows = await res.json<Record<string, unknown>>();
          clickRow = rows[0] ?? null;
        } catch {
          // fallback to Postgres
        }
      }
      if (!clickRow) {
        const pgClick = await pgPool
          .query(
            `select at, ip, device, country, destination_host
             from public.click_events
             where account_id = $1 and click_id = $2
             limit 1`,
            [auth.accountId!, conv.click_id],
          )
          .catch(() => ({ rows: [] }));
        clickRow = pgClick.rows[0] ?? null;
      }

      return {
        conversion: conv,
        click: clickRow,
        ipMatch: clickRow ? String(clickRow.ip) === conv.ip : true,
        deviceMatch: clickRow ? String(clickRow.device) === conv.device : true,
      };
    },
  );

  // 6. Bulk approve / reject / reverse inside one Postgres transaction + ledger + audit + ClickHouse stream
  app.post(
    '/conversions/bulk',
    { preHandler: [requireAuth, requirePermission('conversions:review')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = bulkConversionSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'ids, action, and reasonCode are required' },
        });
      }

      const targetStatus =
        parsed.data.action === 'approve'
          ? 'approved'
          : parsed.data.action === 'reject'
            ? 'rejected'
            : 'reversed';

      const client = await pgPool.connect();
      const updatedRows: Array<Record<string, unknown>> = [];

      try {
        await client.query('BEGIN');
        const sel = await client.query(
          `select * from public.conversions where account_id = $1 and id = any($2::uuid[]) for update`,
          [auth.accountId, parsed.data.ids],
        );

        for (const row of sel.rows) {
          const allowed = ALLOWED_TRANSITIONS[row.status] ?? [];
          if (!allowed.includes(targetStatus)) {
            await client.query('ROLLBACK');
            return reply.code(409).send({
              error: {
                code: 'INVALID_TRANSITION',
                message: `Cannot transition conversion ${row.id} from ${row.status} to ${targetStatus}`,
              },
            });
          }

          const upd = await client.query(
            `update public.conversions
             set status = $1, reason_code = $2, reviewed_by = $3, reviewed_at = now()
             where id = $4 returning *`,
            [targetStatus, parsed.data.reasonCode, auth.userId, row.id],
          );
          const updated = upd.rows[0];
          updatedRows.push(updated);

          if (targetStatus === 'approved') {
            await client.query(
              `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id)
               values ($1, $2, 'conversion_payout', $3, $4, 'conversion', $5)
               on conflict (account_id, type, ref_type, ref_id) do nothing`,
              [auth.accountId, row.publisher_id, row.payout_minor, row.currency, row.id],
            );
          } else if (targetStatus === 'reversed') {
            await client.query(
              `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id)
               values ($1, $2, 'reversal', $3, $4, 'conversion', $5)
               on conflict (account_id, type, ref_type, ref_id) do nothing`,
              [auth.accountId, row.publisher_id, -Math.abs(row.payout_minor), row.currency, row.id],
            );
          }

          await client.query(
            `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, before, after, ip)
             values ($1, $2, $3, $4, 'conversion', $5, $6, $7, $8)`,
            [
              auth.accountId,
              auth.userId,
              auth.role,
              `conversion.${targetStatus}`,
              row.id,
              JSON.stringify({ status: row.status }),
              JSON.stringify({ status: targetStatus, reasonCode: parsed.data.reasonCode }),
              req.ip,
            ],
          );
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      // Append updated conversion_events to Redis stream for ClickHouse rollups
      if (updatedRows.length > 0) {
        await redis.connect().catch(() => undefined);
        const pipe = redis.pipeline();
        const ver = Date.now();
        for (const r of updatedRows) {
          pipe.xadd(
            'events:conversion',
            '*',
            'payload',
            JSON.stringify({
              conversionId: r.id,
              clickId: r.click_id,
              accountId: r.account_id,
              offerId: r.offer_id,
              publisherId: r.publisher_id,
              subPublisherId: r.sub_publisher_id ?? '',
              networkId: r.network_id ?? '',
              status: r.status,
              reasonCode: r.reason_code ?? '',
              revenueMinor: r.revenue_minor,
              payoutMinor: r.payout_minor,
              currency: r.currency,
              ctitSeconds: r.ctit_seconds,
              fraudScore: r.fraud_score,
              version: ver,
              at: new Date(String(r.at)).toISOString(),
            }),
          );
        }
        await pipe.exec();
      }

      return { ok: true, updated: updatedRows.length, status: targetStatus };
    },
  );

  // 7. Manual click-to-conversion (Afflooper convert-to-conversion parity)
  app.post(
    '/clicks/:clickId/convert',
    { preHandler: [requireAuth, requirePermission('conversions:manual_add')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });
      }
      const { clickId } = req.params as { clickId: string };
      const parsed = manualConvertSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid conversion payload' },
        });
      }

      // 1. Lookup click from Redis (fast path) or ClickHouse (scoped by account_id)
      let clickMeta: {
        offerId: string;
        publisherId: string;
        subPublisherId: string | null;
        networkId: string | null;
        at: string;
        ip: string;
        device: string;
        state: string;
        fraudScore: number;
        fraudReasons: string[];
        revenueMinor?: number;
        payoutMinor?: number;
        currency?: string;
        allowDuplicateConversions?: boolean;
      } | null = null;

      try {
        await redis.connect().catch(() => undefined);
        const raw = await redis.get(`click:${clickId}`);
        if (raw) {
          const c = JSON.parse(raw) as Record<string, unknown>;
          if (c.accountId === auth.accountId) {
            clickMeta = {
              offerId: String(c.offerId),
              publisherId: String(c.publisherId),
              subPublisherId: c.subPublisherId ? String(c.subPublisherId) : null,
              networkId: c.networkId ? String(c.networkId) : null,
              at: String(c.at ?? new Date().toISOString()),
              ip: String(c.ip ?? ''),
              device: String(c.device ?? 'pc'),
              state: String(c.state ?? ''),
              fraudScore: Number(c.fraudScore ?? 0),
              fraudReasons: Array.isArray(c.fraudReasons) ? (c.fraudReasons as string[]) : [],
              revenueMinor: typeof c.revenueMinor === 'number' ? c.revenueMinor : undefined,
              payoutMinor: typeof c.payoutMinor === 'number' ? c.payoutMinor : undefined,
              currency: typeof c.currency === 'string' ? c.currency : undefined,
              allowDuplicateConversions: Boolean(c.allowDuplicateConversions),
            };
          }
        }
      } catch {
        // fallback to ClickHouse
      }

      if (!clickMeta && process.env.CLICKHOUSE_URL) {
        try {
          const chRes = await clickhouse.query({
            query: `SELECT offer_id, publisher_id, sub_publisher_id, network_id, at, toString(ip) AS ip, toString(device) AS device, state, fraud_score, fraud_reasons
                    FROM brand_analytics.click_events
                    WHERE account_id = {accountId:String} AND click_id = {clickId:String}
                    LIMIT 1`,
            query_params: { accountId: auth.accountId, clickId },
            format: 'JSONEachRow',
          });
          const rows = await chRes.json<Record<string, unknown>>();
          const ch = rows[0];
          if (ch) {
            clickMeta = {
              offerId: String(ch.offer_id),
              publisherId: String(ch.publisher_id),
              subPublisherId: ch.sub_publisher_id ? String(ch.sub_publisher_id) : null,
              networkId: ch.network_id ? String(ch.network_id) : null,
              at: String(ch.at ?? new Date().toISOString()),
              ip: String(ch.ip ?? ''),
              device: String(ch.device ?? 'pc'),
              state: String(ch.state ?? ''),
              fraudScore: Number(ch.fraud_score ?? 0),
              fraudReasons: Array.isArray(ch.fraud_reasons) ? (ch.fraud_reasons as string[]) : [],
            };
          }
        } catch {
          // fallback to Postgres
        }
      }

      if (!clickMeta) {
        const pgClick = await pgPool
          .query(
            `select offer_id, publisher_id, sub_publisher_id, network_id, at, ip, device, state, fraud_score, fraud_reasons
             from public.click_events
             where account_id = $1 and click_id = $2
             limit 1`,
            [auth.accountId, clickId],
          )
          .catch(() => ({ rows: [] }));
        const ch = pgClick.rows[0];
        if (ch) {
          clickMeta = {
            offerId: String(ch.offer_id),
            publisherId: String(ch.publisher_id),
            subPublisherId: ch.sub_publisher_id ? String(ch.sub_publisher_id) : null,
            networkId: ch.network_id ? String(ch.network_id) : null,
            at: String(ch.at ?? new Date().toISOString()),
            ip: String(ch.ip ?? ''),
            device: String(ch.device ?? 'pc'),
            state: String(ch.state ?? ''),
            fraudScore: Number(ch.fraud_score ?? 0),
            fraudReasons: Array.isArray(ch.fraud_reasons) ? (ch.fraud_reasons as string[]) : [],
          };
        }
      }

      if (!clickMeta) {
        return reply.code(404).send({ error: { code: 'CLICK_NOT_FOUND', message: 'Click not found' } });
      }

      // 2. Resolve offer/network/override defaults from Postgres
      const offerRes = await pgPool.query(
        `select o.revenue_minor, o.payout_minor, o.currency, o.network_id,
                coalesce(n.allow_duplicate_conversions, false) as allow_dup,
                oa.payout_override_minor
         from public.offers o
         left join public.networks n on n.id = o.network_id
         left join public.offer_assignments oa on oa.offer_id = o.id and oa.publisher_id = $2
         where o.account_id = $1 and o.id = $3
         limit 1`,
        [auth.accountId, clickMeta.publisherId, clickMeta.offerId],
      );
      const offerRow = offerRes.rows[0];
      const allowDuplicate = Boolean(offerRow?.allow_dup ?? clickMeta.allowDuplicateConversions);
      const revenueMinor =
        parsed.data.revenueMinor ??
        Number(offerRow?.revenue_minor ?? clickMeta.revenueMinor ?? 0);
      const payoutMinor =
        parsed.data.payoutMinor ??
        Number(offerRow?.payout_override_minor ?? offerRow?.payout_minor ?? clickMeta.payoutMinor ?? 0);
      const currency = String(offerRow?.currency ?? clickMeta.currency ?? 'USD');
      const networkId = offerRow?.network_id ?? clickMeta.networkId ?? null;
      const reasonCode = parsed.data.reasonCode?.trim() || 'manual_convert';
      const ctitSeconds = Math.max(
        0,
        Math.round((Date.now() - new Date(clickMeta.at).getTime()) / 1000),
      );

      if (!allowDuplicate) {
        const existing = await pgPool.query(
          `select id from public.conversions where account_id = $1 and click_id = $2 limit 1`,
          [auth.accountId, clickId],
        );
        if (existing.rows.length > 0) {
          return reply.code(409).send({
            error: { code: 'DUPLICATE_CONVERSION', message: 'Click is already converted' },
          });
        }
      }

      const client = await pgPool.connect();
      let inserted: Record<string, unknown>;
      try {
        await client.query('BEGIN');
        const ins = await client.query(
          `insert into public.conversions (
             account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id,
             status, reason_code, revenue_minor, payout_minor, currency, txn_id,
             ip, device, state, ctit_seconds, fraud_score, fraud_reasons, allow_duplicate,
             reviewed_by, reviewed_at
           ) values (
             $1, $2, $3, $4, $5, $6,
             'approved', $7, $8, $9, $10, $11,
             $12, $13, $14, $15, $16, $17, $18,
             $19, now()
           ) returning *`,
          [
            auth.accountId,
            clickId,
            clickMeta.offerId,
            clickMeta.publisherId,
            clickMeta.subPublisherId,
            networkId,
            reasonCode,
            revenueMinor,
            payoutMinor,
            currency,
            `manual_${Date.now()}`,
            clickMeta.ip,
            clickMeta.device,
            clickMeta.state,
            ctitSeconds,
            clickMeta.fraudScore,
            clickMeta.fraudReasons,
            allowDuplicate,
            auth.userId,
          ],
        );
        inserted = ins.rows[0];

        await client.query(
          `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id)
           values ($1, $2, 'conversion_payout', $3, $4, 'conversion', $5)
           on conflict (account_id, type, ref_type, ref_id) do nothing`,
          [auth.accountId, clickMeta.publisherId, payoutMinor, currency, inserted.id],
        );

        await client.query(
          `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
           values ($1, $2, $3, 'click.converted_manually', 'conversion', $4, $5, $6)`,
          [
            auth.accountId,
            auth.userId,
            auth.role,
            inserted.id,
            JSON.stringify({ clickId, revenueMinor, payoutMinor, currency, reasonCode }),
            req.ip,
          ],
        );

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      await redis
        .xadd(
          'events:conversion',
          '*',
          'payload',
          JSON.stringify({
            conversionId: inserted.id,
            clickId: inserted.click_id,
            accountId: inserted.account_id,
            offerId: inserted.offer_id,
            publisherId: inserted.publisher_id,
            subPublisherId: inserted.sub_publisher_id ?? '',
            networkId: inserted.network_id ?? '',
            status: inserted.status,
            reasonCode: inserted.reason_code ?? '',
            revenueMinor: inserted.revenue_minor,
            payoutMinor: inserted.payout_minor,
            currency: inserted.currency,
            ctitSeconds: inserted.ctit_seconds,
            fraudScore: inserted.fraud_score,
            version: Date.now(),
            at: new Date(String(inserted.at)).toISOString(),
          }),
        )
        .catch(() => undefined);

      return reply.code(201).send({ conversion: inserted });
    },
  );
}
