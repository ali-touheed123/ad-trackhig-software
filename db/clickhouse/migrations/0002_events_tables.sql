-- Phase 4: ClickHouse event tables (append-only)
CREATE TABLE IF NOT EXISTS brand_analytics.click_events (
  account_id String,
  click_id String,
  offer_id String,
  publisher_id String,
  sub_publisher_id String DEFAULT '',
  network_id String DEFAULT '',
  domain_id String DEFAULT '',
  at DateTime64(3, 'UTC'),
  ip IPv6,
  country LowCardinality(String),
  state String DEFAULT '',
  device Enum8('pc' = 1, 'android' = 2, 'ios' = 3, 'tablet' = 4),
  os String DEFAULT '',
  browser String DEFAULT '',
  referrer String DEFAULT '',
  sub1 String DEFAULT '',
  sub2 String DEFAULT '',
  sub3 String DEFAULT '',
  sub4 String DEFAULT '',
  sub5 String DEFAULT '',
  fraud_score Float32 DEFAULT 0,
  fraud_reasons Array(LowCardinality(String)) DEFAULT [],
  status Enum8('valid' = 1, 'blocked' = 2, 'converted' = 3),
  destination_host String DEFAULT '',
  INDEX idx_click_id click_id TYPE bloom_filter(0.01) GRANULARITY 1
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(at)
ORDER BY (account_id, offer_id, toDate(at), publisher_id, click_id)
TTL toDateTime(at) + INTERVAL 13 MONTH;

CREATE TABLE IF NOT EXISTS brand_analytics.conversion_events (
  conversion_id String,
  click_id String,
  account_id String,
  offer_id String,
  publisher_id String,
  sub_publisher_id String DEFAULT '',
  network_id String DEFAULT '',
  status Enum8('pending' = 1, 'approved' = 2, 'rejected' = 3, 'reversed' = 4),
  reason_code String DEFAULT '',
  revenue_minor Int64 DEFAULT 0,
  payout_minor Int64 DEFAULT 0,
  currency LowCardinality(String) DEFAULT 'USD',
  ctit_seconds Int32 DEFAULT 0,
  fraud_score Float32 DEFAULT 0,
  version UInt64,
  at DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(version)
PARTITION BY toYYYYMM(at)
ORDER BY (account_id, offer_id, toDate(at), conversion_id);
