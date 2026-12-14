import { afterAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import { evaluateSingleRule, type AutomationRuleRow } from './automation.js';
import { createChClient } from './ingest.js';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
const pg = new Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
});
const ch = createChClient({
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? 'http://127.0.0.1:8123',
  clickhouseDatabase: process.env.CLICKHOUSE_DATABASE ?? 'brand_analytics',
  clickhouseUser: process.env.CLICKHOUSE_USER ?? 'default',
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? 'clickhouse_dev',
});

afterAll(async () => {
  await pg.end();
  await ch.close();
  redis.disconnect();
});

describe('Phase 10: Automation Worker Rules & Idempotency', () => {
  it('does nothing when conditions are not met and prevents double-run in same minute', async () => {
    const acctRes = await pg.query(
      `select id from public.accounts where display_code = 'TEN-101' limit 1`,
    );
    const accountId = acctRes.rows[0].id as string;

    // Ensure at least one active offer is expiring within 7 days regardless of wall-clock date
    const offerRes = await pg.query(
      `select id, expires_at from public.offers where account_id = $1 and status = 'active' limit 1`,
      [accountId],
    );
    const targetOffer = offerRes.rows[0] as { id: string; expires_at: Date | null };
    await pg.query(
      `update public.offers set expires_at = now() + interval '2 days' where id = $1`,
      [targetOffer.id],
    );

    const ruleRes = await pg.query(
      `insert into public.automation_rules (account_id, name, trigger_type, trigger_params, action_type, require_confirm)
       values ($1, 'Test Expiring Rule', 'offer_expiring', '{"days":7}'::jsonb, 'alert', false)
       returning *`,
      [accountId],
    );
    const rule = ruleRes.rows[0] as AutomationRuleRow;

    try {
      const minute = Math.floor(Date.now() / 60_000) + 99999;
      const first = await evaluateSingleRule(rule, pg, ch, redis, minute);
      expect(first.acted).toBe(true);
      expect(first.summary).toContain('Expiring offer alert');

      // Second run in same minute must NOT double-act (Redis per-rule lock)
      const second = await evaluateSingleRule(rule, pg, ch, redis, minute);
      expect(second.acted).toBe(false);

      // Non-matching rule: clicks_no_conversions with high threshold
      const noMatchRuleRes = await pg.query(
        `insert into public.automation_rules (account_id, name, trigger_type, trigger_params, action_type, require_confirm)
         values ($1, 'No Match Rule', 'clicks_no_conversions', '{"minClicks":999999999}'::jsonb, 'alert', false)
         returning *`,
        [accountId],
      );
      try {
        const noMatch = await evaluateSingleRule(
          noMatchRuleRes.rows[0] as AutomationRuleRow,
          pg,
          ch,
          redis,
          minute + 1,
        );
        expect(noMatch.acted).toBe(false);
      } finally {
        await pg.query(`delete from public.automation_rules where id = $1`, [noMatchRuleRes.rows[0].id]);
      }
    } finally {
      await pg.query(`delete from public.automation_rules where id = $1`, [rule.id]);
      await pg.query(`update public.offers set expires_at = $2 where id = $1`, [
        targetOffer.id,
        targetOffer.expires_at,
      ]);
    }
  });
});
