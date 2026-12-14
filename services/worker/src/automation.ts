import type { ClickHouseClient } from '@clickhouse/client';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { runAutoApprovalOnce } from './autoApprove.js';

export interface AutomationRuleRow {
  id: string;
  account_id: string;
  name: string;
  trigger_type: 'offer_expiring' | 'cap_reached' | 'clicks_no_conversions' | 'proxy_traffic' | 'unchecked_conversion';
  trigger_params: Record<string, unknown>;
  action_type: 'alert' | 'pause_offer' | 'use_fallback' | 'block_click' | 'auto_approve';
  require_confirm: boolean;
}

export async function evaluateSingleRule(
  rule: AutomationRuleRow,
  pg: Pool,
  ch: ClickHouseClient,
  redis: Redis,
  minuteBucket = Math.floor(Date.now() / 60_000),
): Promise<{ acted: boolean; summary?: string; affectedIds?: string[] }> {
  const lockKey = `lock:rule:${rule.id}:${minuteBucket}`;
  const acquired = await redis.set(lockKey, '1', 'EX', 55, 'NX');
  if (acquired !== 'OK') {
    return { acted: false };
  }

  let affectedIds: string[] = [];
  let summary = '';

  if (rule.trigger_type === 'offer_expiring') {
    const days = Number(rule.trigger_params.days ?? 3);
    const res = await pg.query(
      `select id, display_code from public.offers
       where account_id = $1 and status = 'active'
         and expires_at is not null
         and expires_at >= now() and expires_at <= now() + ($2 || ' days')::interval`,
      [rule.account_id, days],
    );
    if (res.rows.length === 0) return { acted: false };
    affectedIds = res.rows.map((r) => r.id);
    summary = `Expiring offer alert (${res.rows.map((r) => r.display_code).join(', ')})`;
  } else if (rule.trigger_type === 'cap_reached') {
    const res = await pg.query(
      `select id, display_code from public.offers where account_id = $1 and status = 'capped'`,
      [rule.account_id],
    );
    if (res.rows.length === 0) return { acted: false };
    affectedIds = res.rows.map((r) => r.id);
    summary = `Cap reached on ${res.rows.length} offer(s): ${res.rows.map((r) => r.display_code).join(', ')}`;
  } else if (rule.trigger_type === 'clicks_no_conversions') {
    const minClicks = Number(rule.trigger_params.minClicks ?? 100);
    const chRes = await ch.query({
      query: `SELECT offer_id, sum(clicks) AS clicks, sum(conversions_pending + conversions_approved) AS convs
              FROM brand_analytics.stats_hourly
              WHERE account_id = {accountId:String} AND bucket >= now() - INTERVAL 24 HOUR
              GROUP BY offer_id
              HAVING clicks >= {minClicks:UInt64} AND convs = 0`,
      query_params: { accountId: rule.account_id, minClicks },
      format: 'JSONEachRow',
    });
    const rows = await chRes.json<{ offer_id: string }>();
    if (rows.length === 0) return { acted: false };
    affectedIds = rows.map((r) => r.offer_id);

    if (rule.action_type === 'pause_offer' && !rule.require_confirm) {
      await pg.query(
        `update public.offers set status = 'paused' where account_id = $1 and id = any($2::uuid[])`,
        [rule.account_id, affectedIds],
      );
      summary = `Paused ${affectedIds.length} offer(s) with >=${minClicks} clicks and 0 conversions`;
    } else {
      summary = `Detected ${affectedIds.length} offer(s) with >=${minClicks} clicks and 0 conversions`;
    }
  } else if (rule.trigger_type === 'proxy_traffic') {
    const minScore = Number(rule.trigger_params.minFraudScore ?? 0.6);
    const chRes = await ch.query({
      query: `SELECT DISTINCT toString(ip) AS ip
              FROM brand_analytics.click_events
              WHERE account_id = {accountId:String}
                AND at >= now() - INTERVAL 1 HOUR
                AND fraud_score >= {minScore:Float32}
              LIMIT 50`,
      query_params: { accountId: rule.account_id, minScore },
      format: 'JSONEachRow',
    });
    const rows = await chRes.json<{ ip: string }>();
    if (rows.length === 0) return { acted: false };
    affectedIds = rows.map((r) => r.ip);

    if (rule.action_type === 'block_click' && !rule.require_confirm) {
      for (const ip of affectedIds) {
        await pg.query(
          `insert into public.ip_blocklist (account_id, ip_or_cidr, reason)
           values ($1, $2, 'Automated proxy/fraud block')
           on conflict (account_id, ip_or_cidr) do nothing`,
          [rule.account_id, ip],
        );
      }
      summary = `Blocked ${affectedIds.length} high-fraud IP(s)`;
    } else {
      summary = `Flagged ${affectedIds.length} high-fraud IP(s)`;
    }
  } else if (rule.trigger_type === 'unchecked_conversion') {
    const approved = await runAutoApprovalOnce(pg, redis);
    if (approved === 0) return { acted: false };
    summary = `Auto-approved ${approved} pending conversion(s)`;
  }

  const runStatus =
    rule.require_confirm && (rule.action_type === 'pause_offer' || rule.action_type === 'block_click')
      ? 'pending_confirm'
      : 'completed';

  await pg.query(
    `insert into public.automation_runs (account_id, rule_id, status, summary, affected_ids)
     values ($1, $2, $3, $4, $5)`,
    [rule.account_id, rule.id, runStatus, summary, affectedIds],
  );
  await pg.query(
    `update public.automation_rules set last_ran_at = now(), run_count = run_count + 1 where id = $1`,
    [rule.id],
  );
  await pg.query(
    `insert into public.notifications (account_id, heading, body, template)
     values ($1, $2, $3, 'automation_alert')`,
    [rule.account_id, `Automation: ${rule.name}`, summary],
  );

  return { acted: true, summary, affectedIds };
}

export async function runAutomationsTick(
  pg: Pool,
  ch: ClickHouseClient,
  redis: Redis,
): Promise<number> {
  const minuteBucket = Math.floor(Date.now() / 60_000);
  const globalLock = await redis.set(`lock:automation:${minuteBucket}`, '1', 'EX', 55, 'NX');
  if (globalLock !== 'OK') return 0;

  const res = await pg.query(
    `select id, account_id, name, trigger_type, trigger_params, action_type, require_confirm
     from public.automation_rules where status = 'active'`,
  );

  let runs = 0;
  for (const rule of res.rows as AutomationRuleRow[]) {
    const out = await evaluateSingleRule(rule, pg, ch, redis, minuteBucket);
    if (out.acted) runs++;
  }
  return runs;
}
