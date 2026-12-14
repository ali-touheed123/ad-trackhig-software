import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { createChClient, ensureConsumerGroups, runIngestOnce } from './ingest.js';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
const ch = createChClient({
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
  clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
});

beforeAll(async () => {
  await ensureConsumerGroups(redis);
});

afterAll(async () => {
  await ch.close();
  redis.disconnect();
});

describe('Phase 4: Ingest Worker', () => {
  it('drains click_events from Redis stream into ClickHouse without loss', async () => {
    const tag = `worker_test_${Date.now()}`;
    await redis.xadd(
      'events:click',
      '*',
      'payload',
      JSON.stringify({
        accountId: 'test-acct',
        clickId: `clk_${tag}`,
        offerId: 'test-offer',
        publisherId: 'test-pub',
        at: new Date().toISOString(),
        ip: '127.0.0.1',
        country: 'US',
        device: 'pc',
        status: 'valid',
        sub1: tag,
      }),
    );

    let drained = 0;
    for (let i = 0; i < 5; i++) {
      const res = await runIngestOnce(redis, ch, { consumerName: 'vitest-worker', batchSize: 5000 });
      drained += res.clicks;
      if (res.clicks === 0 && drained > 0) break;
    }
    expect(drained).toBeGreaterThanOrEqual(1);

    const qRes = await ch.query({
      query: `SELECT count() AS cnt FROM brand_analytics.click_events WHERE click_id = {id:String}`,
      query_params: { id: `clk_${tag}` },
      format: 'JSONEachRow',
    });
    const rows = await qRes.json<{ cnt: string }>();
    expect(Number(rows[0]?.cnt ?? 0)).toBe(1);
  });
});
