-- Phase 6: ClickHouse hourly/daily rollups + materialized views
CREATE TABLE IF NOT EXISTS brand_analytics.stats_hourly (
  account_id String,
  bucket DateTime('UTC'),
  offer_id String,
  publisher_id String,
  network_id String,
  country LowCardinality(String),
  device Enum8('pc' = 1, 'android' = 2, 'ios' = 3, 'tablet' = 4),
  os String,
  clicks UInt64,
  unique_clicks AggregateFunction(uniq, UInt64),
  blocked_clicks UInt64,
  conversions_pending Int64,
  conversions_approved Int64,
  conversions_rejected Int64,
  conversions_reversed Int64,
  revenue_minor Int64,
  payout_minor Int64
)
ENGINE = AggregatingMergeTree()
PARTITION BY toYYYYMM(bucket)
ORDER BY (account_id, bucket, offer_id, publisher_id, network_id, country, device, os);

CREATE MATERIALIZED VIEW IF NOT EXISTS brand_analytics.mv_clicks_hourly
TO brand_analytics.stats_hourly
AS SELECT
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
GROUP BY account_id, bucket, offer_id, publisher_id, network_id, country, device, os, status, ip, os, browser;

CREATE MATERIALIZED VIEW IF NOT EXISTS brand_analytics.mv_conversions_hourly
TO brand_analytics.stats_hourly
AS SELECT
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
GROUP BY account_id, bucket, offer_id, publisher_id, network_id, status, revenue_minor, payout_minor;

CREATE TABLE IF NOT EXISTS brand_analytics.stats_daily (
  account_id String,
  day Date,
  offer_id String,
  publisher_id String,
  network_id String,
  country LowCardinality(String),
  device Enum8('pc' = 1, 'android' = 2, 'ios' = 3, 'tablet' = 4),
  clicks SimpleAggregateFunction(sum, UInt64),
  blocked_clicks SimpleAggregateFunction(sum, UInt64),
  conversions_approved SimpleAggregateFunction(sum, Int64),
  revenue_minor SimpleAggregateFunction(sum, Int64),
  payout_minor SimpleAggregateFunction(sum, Int64)
)
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(day)
ORDER BY (account_id, day, offer_id, publisher_id, network_id, country, device);
