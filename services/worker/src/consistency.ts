import type { ClickHouseClient } from '@clickhouse/client';
import type { Pool } from 'pg';

export async function runDailyConsistencyCheck(pg: Pool, ch: ClickHouseClient): Promise<{
  yesterday: string;
  postgresCount: number;
  clickhouseCount: number;
  drift: number;
}> {
  const y = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);

  const pgRes = await pg.query(
    `select count(*)::int as cnt from public.conversions where at >= $1::date and at < ($1::date + interval '1 day')`,
    [y],
  );
  const postgresCount = Number(pgRes.rows[0]?.cnt ?? 0);

  const chRes = await ch.query({
    query: `SELECT count(DISTINCT conversion_id) AS cnt FROM brand_analytics.conversion_events WHERE toDate(at) = {day:String}`,
    query_params: { day: y },
    format: 'JSONEachRow',
  });
  const chRows = await chRes.json<{ cnt: string }>();
  const clickhouseCount = Number(chRows[0]?.cnt ?? 0);
  const drift = postgresCount - clickhouseCount;

  if (drift !== 0) {
    console.warn(`[consistency] Drift detected for ${y}: pg=${postgresCount}, ch=${clickhouseCount}`);
  }
  return { yesterday: y, postgresCount, clickhouseCount, drift };
}
