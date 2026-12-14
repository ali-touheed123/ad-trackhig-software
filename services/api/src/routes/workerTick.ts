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
    await clickhouse.insert({
      table: `brand_analytics.${table}`,
      values: rows,
      format: 'JSONEachRow',
    });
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

    const hasClickHouse = Boolean(process.env.CLICKHOUSE_URL || process.env.NODE_ENV !== 'production');
    const [clicksDrained, convsDrained] = hasClickHouse
      ? await Promise.all([
          drainStream('events:click', 'click_events').catch(() => 0),
          drainStream('events:conversion', 'conversion_events').catch(() => 0),
        ])
      : [0, 0];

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
