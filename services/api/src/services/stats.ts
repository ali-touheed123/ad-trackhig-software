import crypto from 'node:crypto';
import { clickhouse, pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';

export const ALLOWED_DIMENSIONS = [
  'date',
  'hour',
  'offer',
  'publisher',
  'network',
  'country',
  'state',
  'device',
  'os',
  'sub1',
  'sub2',
  'sub3',
  'sub4',
  'sub5',
] as const;

export type ReportDimension = (typeof ALLOWED_DIMENSIONS)[number];

export const ALLOWED_METRICS = [
  'clicks',
  'uniqueClicks',
  'blockedClicks',
  'conversions',
  'revenueMinor',
  'payoutMinor',
  'profitMinor',
  'marginPct',
  'cr',
  'epcMinor',
] as const;

export type ReportMetric = (typeof ALLOWED_METRICS)[number];

export interface StatsQueryInput {
  accountId: string;
  groupBy: string[];
  metrics: string[];
  from: string;
  to: string;
  tz?: string;
  filters?: {
    offerId?: string;
    publisherId?: string;
    networkId?: string;
    country?: string;
    device?: string;
  };
  compare?: boolean;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface StatsRow {
  dimensions: Record<string, string>;
  clicks: number;
  uniqueClicks: number;
  blockedClicks: number;
  conversions: number;
  revenueMinor: number;
  payoutMinor: number;
  profitMinor: number;
  marginPct: number;
  cr: number;
  epcMinor: number;
}

export interface StatsQueryResult {
  rows: StatsRow[];
  totals: Omit<StatsRow, 'dimensions'>;
  previousTotals?: Omit<StatsRow, 'dimensions'>;
  deltas?: Record<string, number>;
  page: number;
  pageSize: number;
  total: number;
}

export interface EntityRollupMetrics {
  clicks: number;
  conversions: number;
  revenueMinor: number;
  payoutMinor: number;
  cr: number;
  epcMinor: number;
}

const RAW_ONLY_DIMS = new Set(['state', 'sub1', 'sub2', 'sub3', 'sub4', 'sub5']);

function computeDerived(raw: {
  clicks: number;
  uniqueClicks: number;
  blockedClicks: number;
  conversions: number;
  revenueMinor: number;
  payoutMinor: number;
}): Omit<StatsRow, 'dimensions'> {
  const profitMinor = raw.revenueMinor - raw.payoutMinor;
  const marginPct = raw.revenueMinor > 0 ? Math.round((profitMinor / raw.revenueMinor) * 10000) / 100 : 0;
  const cr = raw.clicks > 0 ? Math.round((raw.conversions / raw.clicks) * 10000) / 100 : 0;
  const epcMinor = raw.clicks > 0 ? Math.round(raw.revenueMinor / raw.clicks) : 0;
  return { ...raw, profitMinor, marginPct, cr, epcMinor };
}

function pctDelta(curr: number, prev: number): number {
  if (prev === 0) return curr > 0 ? 100 : 0;
  return Math.round(((curr - prev) / Math.abs(prev)) * 1000) / 10;
}

function shiftDateRange(from: string, to: string): { prevFrom: string; prevTo: string } {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const days = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86400000) + 1);
  const pf = new Date(f.getTime() - days * 86400000);
  const pt = new Date(t.getTime() - days * 86400000);
  return {
    prevFrom: pf.toISOString().slice(0, 10),
    prevTo: pt.toISOString().slice(0, 10),
  };
}

async function runSinglePeriod(input: StatsQueryInput): Promise<{
  rows: StatsRow[];
  totals: Omit<StatsRow, 'dimensions'>;
  total: number;
}> {
  const tz = input.tz || 'UTC';
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 50));
  const useRaw = input.groupBy.some((d) => RAW_ONLY_DIMS.has(d));

  const dimSelects: string[] = [];
  const groupCols: string[] = [];

  for (const d of input.groupBy) {
    if (d === 'date') {
      const expr = useRaw
        ? `formatDateTime(toStartOfDay(toTimeZone(at, {tz:String})), '%Y-%m-%d')`
        : `formatDateTime(toStartOfDay(toTimeZone(bucket, {tz:String})), '%Y-%m-%d')`;
      dimSelects.push(`${expr} AS dim_date`);
      groupCols.push('dim_date');
    } else if (d === 'hour') {
      const expr = useRaw
        ? `formatDateTime(toTimeZone(at, {tz:String}), '%Y-%m-%d %H:00')`
        : `formatDateTime(toTimeZone(bucket, {tz:String}), '%Y-%m-%d %H:00')`;
      dimSelects.push(`${expr} AS dim_hour`);
      groupCols.push('dim_hour');
    } else if (d === 'offer') {
      dimSelects.push('offer_id AS dim_offer');
      groupCols.push('dim_offer');
    } else if (d === 'publisher') {
      dimSelects.push('publisher_id AS dim_publisher');
      groupCols.push('dim_publisher');
    } else if (d === 'network') {
      dimSelects.push('network_id AS dim_network');
      groupCols.push('dim_network');
    } else if (d === 'country') {
      dimSelects.push('country AS dim_country');
      groupCols.push('dim_country');
    } else if (d === 'device') {
      dimSelects.push('toString(device) AS dim_device');
      groupCols.push('dim_device');
    } else if (d === 'os') {
      dimSelects.push('os AS dim_os');
      groupCols.push('dim_os');
    } else if (d === 'state' || d === 'sub1' || d === 'sub2' || d === 'sub3' || d === 'sub4' || d === 'sub5') {
      dimSelects.push(`${d} AS dim_${d}`);
      groupCols.push(`dim_${d}`);
    }
  }

  const timeCol = useRaw ? 'at' : 'bucket';
  const where = [
    'account_id = {accountId:String}',
    `${timeCol} >= toTimeZone(parseDateTimeBestEffort({fromTs:String}), 'UTC')`,
    `${timeCol} <= toTimeZone(parseDateTimeBestEffort({toTs:String}), 'UTC')`,
  ];
  const params: Record<string, unknown> = {
    accountId: input.accountId,
    tz,
    fromTs: `${input.from} 00:00:00`,
    toTs: `${input.to} 23:59:59`,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };

  if (input.filters?.offerId) {
    where.push('offer_id = {fOfferId:String}');
    params.fOfferId = input.filters.offerId;
  }
  if (input.filters?.publisherId) {
    where.push('publisher_id = {fPublisherId:String}');
    params.fPublisherId = input.filters.publisherId;
  }
  if (input.filters?.networkId) {
    where.push('network_id = {fNetworkId:String}');
    params.fNetworkId = input.filters.networkId;
  }
  if (input.filters?.country) {
    where.push('country = {fCountry:String}');
    params.fCountry = input.filters.country.toUpperCase();
  }
  if (input.filters?.device) {
    where.push('device = {fDevice:String}');
    params.fDevice = input.filters.device;
  }

  const aggSelects = useRaw
    ? [
        'count() AS clicks',
        'uniq(cityHash64(IPv6NumToString(ip), os, browser)) AS unique_clicks',
        "countIf(status = 'blocked') AS blocked_clicks",
        "countIf(status = 'converted') AS conversions",
        'toInt64(0) AS revenue_minor',
        'toInt64(0) AS payout_minor',
      ]
    : [
        'sum(clicks) AS clicks',
        'uniqMerge(unique_clicks) AS unique_clicks',
        'sum(blocked_clicks) AS blocked_clicks',
        'sum(conversions_pending + conversions_approved) AS conversions',
        'sum(revenue_minor) AS revenue_minor',
        'sum(payout_minor) AS payout_minor',
      ];

  const table = useRaw ? 'brand_analytics.click_events' : 'brand_analytics.stats_hourly';
  const selectClause = [...dimSelects, ...aggSelects].join(', ');
  const groupClause = groupCols.length > 0 ? `GROUP BY ${groupCols.join(', ')}` : '';
  const orderClause = groupCols.includes('dim_date')
    ? 'ORDER BY dim_date ASC'
    : groupCols.includes('dim_hour')
      ? 'ORDER BY dim_hour ASC'
      : 'ORDER BY clicks DESC';

  const sql = `
    SELECT ${selectClause}
    FROM ${table}
    WHERE ${where.join(' AND ')}
    ${groupClause}
    ${orderClause}
    LIMIT {limit:UInt32} OFFSET {offset:UInt32}
  `;

  let rawRows: Record<string, unknown>[] = [];
  if (process.env.CLICKHOUSE_URL || env.nodeEnv !== 'production') {
    try {
      const res = await clickhouse.query({ query: sql, query_params: params, format: 'JSONEachRow' });
      rawRows = await res.json<Record<string, unknown>>();
    } catch {
      // Fall back to Postgres conversions summary when ClickHouse is unavailable
      const pgRes = await pgPool
        .query(
          `select count(*)::int as conversions,
                  coalesce(sum(revenue_minor), 0)::bigint as revenue_minor,
                  coalesce(sum(payout_minor), 0)::bigint as payout_minor
           from public.conversions
           where account_id = $1
             and status in ('pending', 'approved')
             and at >= $2::timestamptz
             and at <= $3::timestamptz`,
          [input.accountId, `${input.from}T00:00:00Z`, `${input.to}T23:59:59Z`],
        )
        .catch(() => ({ rows: [] }));
      if (pgRes.rows[0] && input.groupBy.length === 0) {
        rawRows = [
          {
            clicks: 0,
            unique_clicks: 0,
            blocked_clicks: 0,
            conversions: pgRes.rows[0].conversions,
            revenue_minor: pgRes.rows[0].revenue_minor,
            payout_minor: pgRes.rows[0].payout_minor,
          },
        ];
      }
    }
  }

  const rows: StatsRow[] = rawRows.map((r) => {
    const dimensions: Record<string, string> = {};
    for (const d of input.groupBy) {
      dimensions[d] = String(r[`dim_${d}`] ?? '');
    }
    return {
      dimensions,
      ...computeDerived({
        clicks: Number(r.clicks ?? 0),
        uniqueClicks: Number(r.unique_clicks ?? 0),
        blockedClicks: Number(r.blocked_clicks ?? 0),
        conversions: Number(r.conversions ?? 0),
        revenueMinor: Number(r.revenue_minor ?? 0),
        payoutMinor: Number(r.payout_minor ?? 0),
      }),
    };
  });

  const totRaw = rows.reduce(
    (acc, r) => ({
      clicks: acc.clicks + r.clicks,
      uniqueClicks: acc.uniqueClicks + r.uniqueClicks,
      blockedClicks: acc.blockedClicks + r.blockedClicks,
      conversions: acc.conversions + r.conversions,
      revenueMinor: acc.revenueMinor + r.revenueMinor,
      payoutMinor: acc.payoutMinor + r.payoutMinor,
    }),
    { clicks: 0, uniqueClicks: 0, blockedClicks: 0, conversions: 0, revenueMinor: 0, payoutMinor: 0 },
  );

  return { rows, totals: computeDerived(totRaw), total: rows.length };
}

export const statsService = {
  async query(input: StatsQueryInput): Promise<StatsQueryResult> {
    if (input.groupBy.length > 3) {
      throw new Error('VALIDATION_ERROR: Maximum 3 groupBy dimensions allowed');
    }
    for (const d of input.groupBy) {
      if (!ALLOWED_DIMENSIONS.includes(d as ReportDimension)) {
        throw new Error(`VALIDATION_ERROR: Unsupported dimension "${d}"`);
      }
    }
    for (const m of input.metrics) {
      if (!ALLOWED_METRICS.includes(m as ReportMetric)) {
        throw new Error(`VALIDATION_ERROR: Unsupported metric "${m}"`);
      }
    }

    const cacheKey = `cache:stats:${input.accountId}:${crypto
      .createHash('sha1')
      .update(JSON.stringify(input))
      .digest('hex')}`;

    try {
      if (redis.status === 'wait') {
        await redis.connect().catch(() => undefined);
      }
      const cached = await redis.get(cacheKey);
      if (cached) return JSON.parse(cached) as StatsQueryResult;
    } catch {
      // continue without cache
    }

    const curr = await runSinglePeriod(input);
    let previousTotals: Omit<StatsRow, 'dimensions'> | undefined;
    let deltas: Record<string, number> | undefined;

    if (input.compare) {
      const { prevFrom, prevTo } = shiftDateRange(input.from, input.to);
      const prev = await runSinglePeriod({
        ...input,
        groupBy: [],
        from: prevFrom,
        to: prevTo,
        compare: false,
      });
      previousTotals = prev.totals;
      deltas = {
        clicks: pctDelta(curr.totals.clicks, prev.totals.clicks),
        conversions: pctDelta(curr.totals.conversions, prev.totals.conversions),
        cr: pctDelta(curr.totals.cr, prev.totals.cr),
        revenueMinor: pctDelta(curr.totals.revenueMinor, prev.totals.revenueMinor),
        payoutMinor: pctDelta(curr.totals.payoutMinor, prev.totals.payoutMinor),
        profitMinor: pctDelta(curr.totals.profitMinor, prev.totals.profitMinor),
      };
    }

    const result: StatsQueryResult = {
      rows: curr.rows,
      totals: curr.totals,
      previousTotals,
      deltas,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 50,
      total: curr.total,
    };

    await redis.set(cacheKey, JSON.stringify(result), 'EX', 45).catch(() => undefined);
    return result;
  },

  async getOfferRollups(
    accountId: string,
    offerIds: string[],
    range: { from?: string; to?: string },
  ): Promise<Record<string, EntityRollupMetrics>> {
    const out: Record<string, EntityRollupMetrics> = {};
    for (const id of offerIds) {
      out[id] = { clicks: 0, conversions: 0, revenueMinor: 0, payoutMinor: 0, cr: 0, epcMinor: 0 };
    }
    if (offerIds.length === 0) return out;

    const today = new Date().toISOString().slice(0, 10);
    const from = range.from || today;
    const to = range.to || today;

    try {
      const res = await clickhouse.query({
        query: `SELECT offer_id, sum(clicks) AS clicks, sum(conversions_pending + conversions_approved) AS conversions,
                       sum(revenue_minor) AS revenue_minor, sum(payout_minor) AS payout_minor
                FROM brand_analytics.stats_hourly
                WHERE account_id = {accountId:String}
                  AND offer_id IN {offerIds:Array(String)}
                  AND bucket >= parseDateTimeBestEffort({fromTs:String})
                  AND bucket <= parseDateTimeBestEffort({toTs:String})
                GROUP BY offer_id`,
        query_params: { accountId, offerIds, fromTs: `${from} 00:00:00`, toTs: `${to} 23:59:59` },
        format: 'JSONEachRow',
      });
      const rows = await res.json<Record<string, unknown>>();
      for (const r of rows) {
        const id = String(r.offer_id);
        const clicks = Number(r.clicks ?? 0);
        const conversions = Number(r.conversions ?? 0);
        const revenueMinor = Number(r.revenue_minor ?? 0);
        const payoutMinor = Number(r.payout_minor ?? 0);
        out[id] = {
          clicks,
          conversions,
          revenueMinor,
          payoutMinor,
          cr: clicks > 0 ? Math.round((conversions / clicks) * 10000) / 100 : 0,
          epcMinor: clicks > 0 ? Math.round(revenueMinor / clicks) : 0,
        };
      }
    } catch {
      // return zeros on ClickHouse fallback
    }
    return out;
  },

  async getNetworkConversionCounts(
    accountId: string,
    networkIds: string[],
  ): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const id of networkIds) out[id] = 0;
    if (networkIds.length === 0) return out;

    try {
      const res = await clickhouse.query({
        query: `SELECT network_id, sum(conversions_pending + conversions_approved) AS conversions
                FROM brand_analytics.stats_hourly
                WHERE account_id = {accountId:String}
                  AND bucket >= now() - INTERVAL 90 DAY
                  AND network_id IN {networkIds:Array(String)}
                GROUP BY network_id`,
        query_params: { accountId, networkIds },
        format: 'JSONEachRow',
      });
      const rows = await res.json<Record<string, unknown>>();
      for (const r of rows) {
        out[String(r.network_id)] = Number(r.conversions ?? 0);
      }
    } catch {
      // return zeros
    }
    return out;
  },

  async getPublisherRollups(
    accountId: string,
    publisherIds: string[],
    range: { from?: string; to?: string },
  ): Promise<Record<string, EntityRollupMetrics>> {
    const out: Record<string, EntityRollupMetrics> = {};
    for (const id of publisherIds) {
      out[id] = { clicks: 0, conversions: 0, revenueMinor: 0, payoutMinor: 0, cr: 0, epcMinor: 0 };
    }
    if (publisherIds.length === 0) return out;

    const today = new Date().toISOString().slice(0, 10);
    const from = range.from || new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
    const to = range.to || today;

    try {
      const res = await clickhouse.query({
        query: `SELECT publisher_id, sum(clicks) AS clicks, sum(conversions_pending + conversions_approved) AS conversions,
                       sum(revenue_minor) AS revenue_minor, sum(payout_minor) AS payout_minor
                FROM brand_analytics.stats_hourly
                WHERE account_id = {accountId:String}
                  AND publisher_id IN {publisherIds:Array(String)}
                  AND bucket >= parseDateTimeBestEffort({fromTs:String})
                  AND bucket <= parseDateTimeBestEffort({toTs:String})
                GROUP BY publisher_id`,
        query_params: { accountId, publisherIds, fromTs: `${from} 00:00:00`, toTs: `${to} 23:59:59` },
        format: 'JSONEachRow',
      });
      const rows = await res.json<Record<string, unknown>>();
      for (const r of rows) {
        const id = String(r.publisher_id);
        const clicks = Number(r.clicks ?? 0);
        const conversions = Number(r.conversions ?? 0);
        const revenueMinor = Number(r.revenue_minor ?? 0);
        const payoutMinor = Number(r.payout_minor ?? 0);
        out[id] = {
          clicks,
          conversions,
          revenueMinor,
          payoutMinor,
          cr: clicks > 0 ? Math.round((conversions / clicks) * 10000) / 100 : 0,
          epcMinor: clicks > 0 ? Math.round(revenueMinor / clicks) : 0,
        };
      }
    } catch {
      // return zeros
    }
    return out;
  },
};
