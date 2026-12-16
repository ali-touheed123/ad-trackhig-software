import type { FastifyInstance } from 'fastify';
import { clickhouse, pgPool, redis } from '../lib/clients.js';

async function drainStream(
  stream: string,
  table: 'click_events' | 'conversion_events',
  batchSize = 200,
): Promise<number> {
  const group = 'worker-group';
  await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM').catch(() => undefined);

  const res = (await redis.xreadgroup(
    'GROUP',
    group,
    'vercel-cron',
    'COUNT',
    batchSize,
    'STREAMS',
    stream,
    '>',
  )) as Array<[string, Array<[string, string[]]>]> | null;

  if (!res || res.length === 0) return 0;
  const entries = res[0]?.[1] ?? [];
  if (entries.length === 0) return 0;

  const rows: Record<string, unknown>[] = [];
  const ids: string[] = [];
  for (const [id, fields] of entries) {
    ids.push(id);
    const payloadIdx = fields.indexOf('payload');
    const raw = payloadIdx >= 0 ? fields[payloadIdx + 1] : undefined;
    if (raw) {
      try {
        rows.push(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        // skip malformed entry
      }
    }
  }

  if (rows.length > 0) {
    if (process.env.CLICKHOUSE_URL) {
      await clickhouse.insert({
        table: `brand_analytics.${table}`,
        values: rows,
        format: 'JSONEachRow',
      });
    } else if (table === 'click_events') {
      for (const r of rows) {
        await pgPool
          .query(
            `insert into public.click_events (
               account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, domain_id,
               at, ip, country, state, device, os, browser, referrer,
               sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons, status, destination_host
             ) values (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12, $13, $14, $15,
               $16, $17, $18, $19, $20, $21, $22, $23, $24
             ) on conflict (account_id, click_id) do nothing`,
            [
              r.accountId,
              r.clickId,
              r.offerId,
              r.publisherId,
              r.subPublisherId ?? '',
              r.networkId ?? '',
              r.domainId ?? '',
              r.at ?? new Date().toISOString(),
              r.ip ?? '',
              r.country ?? 'US',
              r.state ?? '',
              r.device ?? 'pc',
              r.os ?? '',
              r.browser ?? '',
              r.referrer ?? '',
              r.sub1 ?? '',
              r.sub2 ?? '',
              r.sub3 ?? '',
              r.sub4 ?? '',
              r.sub5 ?? '',
              Number(r.fraudScore ?? 0),
              Array.isArray(r.fraudReasons) ? r.fraudReasons : [],
              r.status ?? 'valid',
              r.destinationHost ?? '',
            ],
          )
          .catch(() => undefined);
      }
    }
  }
  if (ids.length > 0) {
    await redis.xack(stream, group, ...ids);
  }
  return rows.length;
}

export async function workerTickRoutes(app: FastifyInstance): Promise<void> {
  const handler = async (req: { headers: Record<string, unknown>; query: unknown }, reply: { code: (n: number) => { send: (b: unknown) => unknown } }) => {
    const secret = process.env.CRON_SECRET || process.env.INTERNAL_API_SECRET;
    const q = (req.query ?? {}) as { secret?: string };
    const authHeader = String(req.headers.authorization ?? '');
    const headerSecret = String(req.headers['x-internal-secret'] ?? '');

    if (!secret) {
      if (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) {
        return reply.code(503).send({
          error: { code: 'MISCONFIGURED', message: 'CRON_SECRET or INTERNAL_API_SECRET must be configured' },
        });
      }
    } else {
      const ok =
        headerSecret === secret ||
        q.secret === secret ||
        authHeader === `Bearer ${secret}`;
      if (!ok) {
        return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: 'Invalid cron secret' } });
      }
    }

    const [clicksDrained, convsDrained] = await Promise.all([
      drainStream('events:click', 'click_events').catch(() => 0),
      drainStream('events:conversion', 'conversion_events').catch(() => 0),
    ]);

    // Auto-approve conversions past hold window
    const approvedRes = await pgPool
      .query(
        `update public.conversions
         set status = 'approved', reviewed_at = now()
         where status = 'pending' and hold_until is not null and hold_until <= now()`,
      )
      .catch(() => ({ rowCount: 0 }));

    // Mark overdue platform invoices
    const overdueRes = await pgPool
      .query(
        `update public.platform_invoices
         set status = 'overdue'
         where status = 'open' and due_at < now()`,
      )
      .catch(() => ({ rowCount: 0 }));

    return {
      ok: true,
      clicksDrained,
      convsDrained,
      autoApproved: approvedRes.rowCount ?? 0,
      overdueMarked: overdueRes.rowCount ?? 0,
      at: new Date().toISOString(),
    };
  };

  app.get('/internal/worker-tick', handler);
  app.post('/internal/worker-tick', handler);
}
