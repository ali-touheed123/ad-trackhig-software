import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient as createClickHouseClient } from '@clickhouse/client';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) dotenv.config({ path: envLocalPath });
else dotenv.config();

async function main() {
  const ch = createClickHouseClient({
    url: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
    username: process.env.CLICKHOUSE_USER ?? 'default',
    password: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
    database: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  });

  console.log('Truncating stats_hourly and backfilling from click_events + conversion_events...');
  await ch.command({ query: 'TRUNCATE TABLE IF EXISTS brand_analytics.stats_hourly' });

  await ch.command({
    query: `
      INSERT INTO brand_analytics.stats_hourly
      SELECT
        account_id,
        toStartOfHour(at) AS bucket,
        offer_id,
        publisher_id,
        network_id,
        country,
        device,
        os,
        toUInt64(1) AS clicks,
        uniqState(cityHash64(IPv6NumToString(ip), os, browser)) AS unique_clicks,
        toUInt64(if(status = 'blocked', 1, 0)) AS blocked_clicks,
        toInt64(0) AS conversions_pending,
        toInt64(0) AS conversions_approved,
        toInt64(0) AS conversions_rejected,
        toInt64(0) AS conversions_reversed,
        toInt64(0) AS revenue_minor,
        toInt64(0) AS payout_minor
      FROM brand_analytics.click_events
      GROUP BY account_id, bucket, offer_id, publisher_id, network_id, country, device, os, status, ip, os, browser
    `,
  });

  await ch.command({
    query: `
      INSERT INTO brand_analytics.stats_hourly
      SELECT
        account_id,
        toStartOfHour(at) AS bucket,
        offer_id,
        publisher_id,
        network_id,
        'US' AS country,
        CAST('pc' AS Enum8('pc' = 1, 'android' = 2, 'ios' = 3, 'tablet' = 4)) AS device,
        '' AS os,
        toUInt64(0) AS clicks,
        uniqState(toUInt64(0)) AS unique_clicks,
        toUInt64(0) AS blocked_clicks,
        toInt64(if(status = 'pending', 1, 0)) AS conversions_pending,
        toInt64(if(status = 'approved', 1, 0)) AS conversions_approved,
        toInt64(if(status = 'rejected', 1, 0)) AS conversions_rejected,
        toInt64(if(status = 'reversed', 1, 0)) AS conversions_reversed,
        toInt64(if(status IN ('pending', 'approved'), revenue_minor, 0)) AS revenue_minor,
        toInt64(if(status IN ('pending', 'approved'), payout_minor, 0)) AS payout_minor
      FROM brand_analytics.conversion_events
      GROUP BY account_id, bucket, offer_id, publisher_id, network_id, status, revenue_minor, payout_minor
    `,
  });

  console.log('Backfill complete.');
  await ch.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
