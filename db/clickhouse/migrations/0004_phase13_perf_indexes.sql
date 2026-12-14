-- Phase 13: ClickHouse skip indexes for click_events

ALTER TABLE brand_analytics.click_events
  ADD INDEX IF NOT EXISTS idx_at_minmax at TYPE minmax GRANULARITY 4;

ALTER TABLE brand_analytics.click_events
  ADD INDEX IF NOT EXISTS idx_pub_bloom publisher_id TYPE bloom_filter(0.01) GRANULARITY 4;

ALTER TABLE brand_analytics.click_events
  ADD INDEX IF NOT EXISTS idx_sub1_bloom sub1 TYPE bloom_filter(0.01) GRANULARITY 4;
