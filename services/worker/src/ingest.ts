import { createClient as createClickHouseClient, type ClickHouseClient } from '@clickhouse/client';
import type { Redis } from 'ioredis';

export interface IngestConfig {
  clickhouseUrl: string;
  clickhouseDatabase: string;
  clickhouseUser: string;
  clickhousePassword: string;
  consumerName?: string;
  batchSize?: number;
  maxRetries?: number;
}

const CLICK_STREAM = 'events:click';
const CLICK_GROUP = 'cg:click_ingest';
const CONV_STREAM = 'events:conversion';
const CONV_GROUP = 'cg:conversion_ingest';

function toChDateTime64(iso: string): string {
  const d = new Date(iso);
  return d.toISOString().replace('T', ' ').replace('Z', '');
}

export async function ensureConsumerGroups(redis: Redis): Promise<void> {
  for (const [stream, group] of [
    [CLICK_STREAM, CLICK_GROUP],
    [CONV_STREAM, CONV_GROUP],
  ] as const) {
    try {
      await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('BUSYGROUP')) throw err;
    }
  }
}

export function createChClient(cfg: IngestConfig): ClickHouseClient {
  return createClickHouseClient({
    url: cfg.clickhouseUrl,
    username: cfg.clickhouseUser,
    password: cfg.clickhousePassword,
    database: cfg.clickhouseDatabase,
    request_timeout: 10_000,
  });
}

async function processStreamBatch(
  redis: Redis,
  ch: ClickHouseClient,
  opts: {
    stream: string;
    group: string;
    consumer: string;
    table: 'click_events' | 'conversion_events';
    batchSize: number;
    maxRetries: number;
    mapRow: (payload: Record<string, unknown>) => Record<string, unknown>;
  },
): Promise<number> {
  // First claim any pending messages idle > 5s (crash recovery), else read new ('>')
  let entries: Array<[string, string[]]> = [];
  const claimed = (await redis.xautoclaim(
    opts.stream,
    opts.group,
    opts.consumer,
    5000,
    '0-0',
    'COUNT',
    opts.batchSize,
  )) as [string, Array<[string, string[]]>];

  if (claimed?.[1]?.length) {
    entries = claimed[1];
  } else {
    const res = (await redis.xreadgroup(
      'GROUP',
      opts.group,
      opts.consumer,
      'COUNT',
      opts.batchSize,
      'BLOCK',
      500,
      'STREAMS',
      opts.stream,
      '>',
    )) as Array<[string, Array<[string, string[]]>]> | null;
    if (res?.[0]?.[1]?.length) {
      entries = res[0][1];
    }
  }

  if (entries.length === 0) return 0;

  const ids: string[] = [];
  const payloads: Array<Record<string, unknown>> = [];
  for (const [id, fields] of entries) {
    ids.push(id);
    const payloadIdx = fields.indexOf('payload');
    const raw = payloadIdx >= 0 ? fields[payloadIdx + 1] : undefined;
    if (raw) {
      payloads.push(JSON.parse(raw) as Record<string, unknown>);
    }
  }

  if (payloads.length === 0) {
    await redis.xack(opts.stream, opts.group, ...ids);
    return 0;
  }

  const rows = payloads.map(opts.mapRow);
  const t0 = performance.now();

  let attempt = 0;
  while (true) {
    try {
      await ch.insert({
        table: opts.table,
        values: rows,
        format: 'JSONEachRow',
      });
      break;
    } catch (err) {
      attempt++;
      if (attempt >= opts.maxRetries) {
        // Move to dead-letter stream and ack so poison batch doesn't block forever
        const pipe = redis.pipeline();
        for (const p of payloads) {
          pipe.xadd(
            `${opts.stream}:dlq`,
            '*',
            'payload',
            JSON.stringify(p),
            'error',
            err instanceof Error ? err.message : String(err),
          );
        }
        pipe.xack(opts.stream, opts.group, ...ids);
        await pipe.exec();
        return 0;
      }
      await new Promise((r) => setTimeout(r, Math.min(2000, 200 * 2 ** attempt)));
    }
  }

  const insertMs = Math.round(performance.now() - t0);
  await redis.set('metrics:ch_last_insert_ms', String(insertMs), 'EX', 120);
  await redis.xack(opts.stream, opts.group, ...ids);

  // Publish live feed summary per account
  if (opts.table === 'click_events') {
    const byAccount = new Map<string, Array<Record<string, unknown>>>();
    for (const p of payloads) {
      const acct = String(p.accountId ?? '');
      if (!byAccount.has(acct)) byAccount.set(acct, []);
      byAccount.get(acct)!.push(p);
    }
    for (const [acct, items] of byAccount.entries()) {
      await redis.publish(`live:${acct}`, JSON.stringify({ type: 'clicks', items }));
    }
  }

  return rows.length;
}

export async function runIngestOnce(
  redis: Redis,
  ch: ClickHouseClient,
  cfg: Pick<IngestConfig, 'consumerName' | 'batchSize' | 'maxRetries'>,
): Promise<{ clicks: number; conversions: number }> {
  const consumer = cfg.consumerName ?? `worker-${process.pid}`;
  const batchSize = cfg.batchSize ?? 10_000;
  const maxRetries = cfg.maxRetries ?? 5;

  const clicks = await processStreamBatch(redis, ch, {
    stream: CLICK_STREAM,
    group: CLICK_GROUP,
    consumer,
    table: 'click_events',
    batchSize,
    maxRetries,
    mapRow: (p) => ({
      account_id: String(p.accountId ?? ''),
      click_id: String(p.clickId ?? ''),
      offer_id: String(p.offerId ?? ''),
      publisher_id: String(p.publisherId ?? ''),
      sub_publisher_id: String(p.subPublisherId ?? ''),
      network_id: String(p.networkId ?? ''),
      domain_id: String(p.domainId ?? ''),
      at: toChDateTime64(String(p.at ?? new Date().toISOString())),
      ip: String(p.ip ?? '127.0.0.1'),
      country: String(p.country ?? 'US'),
      state: String(p.state ?? ''),
      device: String(p.device ?? 'pc'),
      os: String(p.os ?? ''),
      browser: String(p.browser ?? ''),
      referrer: String(p.referrer ?? ''),
      sub1: String(p.sub1 ?? ''),
      sub2: String(p.sub2 ?? ''),
      sub3: String(p.sub3 ?? ''),
      sub4: String(p.sub4 ?? ''),
      sub5: String(p.sub5 ?? ''),
      fraud_score: Number(p.fraudScore ?? 0),
      fraud_reasons: Array.isArray(p.fraudReasons) ? p.fraudReasons : [],
      status: String(p.status ?? 'valid'),
      destination_host: String(p.destinationHost ?? ''),
    }),
  });

  const conversions = await processStreamBatch(redis, ch, {
    stream: CONV_STREAM,
    group: CONV_GROUP,
    consumer,
    table: 'conversion_events',
    batchSize,
    maxRetries,
    mapRow: (p) => ({
      conversion_id: String(p.conversionId ?? ''),
      click_id: String(p.clickId ?? ''),
      account_id: String(p.accountId ?? ''),
      offer_id: String(p.offerId ?? ''),
      publisher_id: String(p.publisherId ?? ''),
      sub_publisher_id: String(p.subPublisherId ?? ''),
      network_id: String(p.networkId ?? ''),
      status: String(p.status ?? 'pending'),
      reason_code: String(p.reasonCode ?? ''),
      revenue_minor: Number(p.revenueMinor ?? 0),
      payout_minor: Number(p.payoutMinor ?? 0),
      currency: String(p.currency ?? 'USD'),
      ctit_seconds: Number(p.ctitSeconds ?? 0),
      fraud_score: Number(p.fraudScore ?? 0),
      version: Number(p.version ?? Date.now()),
      at: toChDateTime64(String(p.at ?? new Date().toISOString())),
    }),
  });

  return { clicks, conversions };
}
