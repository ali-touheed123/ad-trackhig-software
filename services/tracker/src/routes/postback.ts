import type { FastifyInstance } from 'fastify';
import { evaluateConversionFraud } from '@brand-analytics/fraud';
import { clickhouse, pgPool, redis } from '../lib/clients.js';
import { forwardPublisherPostback, renderPublisherPostbackUrl } from '../lib/postbackForward.js';

interface ClickContext {
  accountId: string;
  clickId: string;
  offerId: string;
  publisherId: string;
  subPublisherId?: string;
  networkId?: string;
  at: string;
  ip: string;
  country: string;
  state: string;
  device: string;
  sub1?: string;
  sub2?: string;
  sub3?: string;
  sub4?: string;
  sub5?: string;
  fraudScore: number;
  fraudReasons: string[];
  revenueMinor: number;
  payoutMinor: number;
  perCountryPayouts?: Array<{ country: string; revenueMinor: number; payoutMinor: number }>;
  currency: string;
  allowDuplicateConversions: boolean;
  holdDays: number;
  defaultPostbackUrl?: string;
}

async function lookupClickContext(clickId: string): Promise<ClickContext | null> {
  try {
    const raw = await redis.get(`click:${clickId}`);
    if (raw) return JSON.parse(raw) as ClickContext;
  } catch {
    // fall through to ClickHouse fallback
  }

  try {
    let chRow: Record<string, unknown> | undefined;
    if (process.env.CLICKHOUSE_URL) {
      const res = await clickhouse.query({
        query: `SELECT account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, at, toString(ip) AS ip, country, state, toString(device) AS device, sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons
                FROM brand_analytics.click_events
                WHERE click_id = {clickId:String}
                LIMIT 1`,
        query_params: { clickId },
        format: 'JSONEachRow',
      });
      const rows = await res.json<Record<string, unknown>>();
      chRow = rows[0];
    } else {
      const pgRes = await pgPool.query(
        `select account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, at, ip, country, state, device, sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons
         from public.click_events
         where click_id = $1
         limit 1`,
        [clickId],
      );
      chRow = pgRes.rows[0];
    }
    if (!chRow) return null;

    const offerRes = await pgPool.query(
      `select o.revenue_minor, o.payout_minor, o.per_country_payouts, o.currency, n.allow_duplicate_conversions, n.hold_days, p.default_postback_url
       from public.offers o
       left join public.networks n on n.id = o.network_id
       left join public.publishers p on p.id = $2
       where o.id = $1 limit 1`,
      [chRow.offer_id, chRow.publisher_id],
    );
    const meta = offerRes.rows[0] ?? {};
    return {
      accountId: String(chRow.account_id),
      clickId: String(chRow.click_id),
      offerId: String(chRow.offer_id),
      publisherId: String(chRow.publisher_id),
      subPublisherId: String(chRow.sub_publisher_id ?? ''),
      networkId: String(chRow.network_id ?? ''),
      at: String(chRow.at),
      ip: String(chRow.ip),
      country: String(chRow.country ?? 'US'),
      state: String(chRow.state ?? ''),
      device: String(chRow.device ?? 'pc'),
      sub1: String(chRow.sub1 ?? ''),
      sub2: String(chRow.sub2 ?? ''),
      sub3: String(chRow.sub3 ?? ''),
      sub4: String(chRow.sub4 ?? ''),
      sub5: String(chRow.sub5 ?? ''),
      fraudScore: Number(chRow.fraud_score ?? 0),
      fraudReasons: (chRow.fraud_reasons as string[]) ?? [],
      revenueMinor: Number(meta.revenue_minor ?? 0),
      payoutMinor: Number(meta.payout_minor ?? 0),
      perCountryPayouts: meta.per_country_payouts ?? [],
      currency: String(meta.currency ?? 'USD'),
      allowDuplicateConversions: Boolean(meta.allow_duplicate_conversions),
      holdDays: Number(meta.hold_days ?? 14),
      defaultPostbackUrl: String(meta.default_postback_url ?? ''),
    };
  } catch {
    return null;
  }
}

export async function postbackRoutes(app: FastifyInstance) {
  const handler = async (
    req: { query: unknown; body: unknown },
    reply: { code: (n: number) => { send: (v: unknown) => unknown }; send: (v: unknown) => unknown },
  ) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const b = ((req.body ?? {}) as Record<string, string | undefined>) ?? {};
    const clickId = q.c ?? b.c ?? q.click_id ?? b.click_id;

    if (!clickId) {
      return reply.code(400).send({ error: { code: 'MISSING_CLICK_ID', message: 'c is required' } });
    }

    const ctx = await lookupClickContext(clickId);
    if (!ctx) {
      return reply.code(404).send({ error: { code: 'CLICK_NOT_FOUND', message: 'Unknown click id' } });
    }

    const networkPayoutRaw = q.payout ?? b.payout;
    const txnId = q.txn ?? b.txn ?? q.txn_id ?? '';
    const now = new Date();
    const ctitSeconds = Math.max(0, Math.round((now.getTime() - new Date(ctx.at).getTime()) / 1000));

    // Payout resolution: publisher override (already in ctx.payoutMinor if set) -> per-country -> offer default -> network-sent
    let resolvedPayout = ctx.payoutMinor;
    let resolvedRevenue = ctx.revenueMinor;
    const countryRate = ctx.perCountryPayouts?.find((p) => p.country === ctx.country);
    if (countryRate) {
      resolvedPayout = countryRate.payoutMinor;
      resolvedRevenue = countryRate.revenueMinor;
    }
    if (networkPayoutRaw !== undefined && !Number.isNaN(Number(networkPayoutRaw))) {
      const sentMinor = Math.round(Number(networkPayoutRaw) * 100);
      if (sentMinor >= 0 && resolvedPayout === 0) resolvedPayout = sentMinor;
    }

    const convFraud = evaluateConversionFraud({
      ctitSeconds,
      clickFraudScore: ctx.fraudScore,
      clickFraudReasons: ctx.fraudReasons,
    });

    const holdUntil = new Date(now.getTime() + ctx.holdDays * 86400_000).toISOString();
    const client = await pgPool.connect();
    let conversionId: string;
    let duplicate = false;

    try {
      await client.query('BEGIN');
      try {
        const ins = await client.query(
          `insert into public.conversions (
            account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id,
            status, revenue_minor, payout_minor, currency, txn_id, ip, device, state,
            ctit_seconds, fraud_score, fraud_reasons, allow_duplicate, hold_until, at
          ) values ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
          returning id`,
          [
            ctx.accountId,
            ctx.clickId,
            ctx.offerId,
            ctx.publisherId,
            ctx.subPublisherId || null,
            ctx.networkId || null,
            resolvedRevenue,
            resolvedPayout,
            ctx.currency,
            txnId,
            ctx.ip,
            ctx.device,
            ctx.state,
            ctitSeconds,
            convFraud.score,
            convFraud.reasons,
            ctx.allowDuplicateConversions,
            holdUntil,
            now.toISOString(),
          ],
        );
        conversionId = ins.rows[0].id;
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          await client.query('ROLLBACK');
          duplicate = true;
          return reply.code(200).send({ ok: true, duplicate: true });
        }
        throw err;
      }
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    if (duplicate) return;

    await redis.xadd(
      'events:conversion',
      '*',
      'payload',
      JSON.stringify({
        conversionId,
        clickId: ctx.clickId,
        accountId: ctx.accountId,
        offerId: ctx.offerId,
        publisherId: ctx.publisherId,
        subPublisherId: ctx.subPublisherId ?? '',
        networkId: ctx.networkId ?? '',
        status: 'pending',
        reasonCode: '',
        revenueMinor: resolvedRevenue,
        payoutMinor: resolvedPayout,
        currency: ctx.currency,
        ctitSeconds,
        fraudScore: convFraud.score,
        version: Date.now(),
        at: now.toISOString(),
      }),
    );

    // Forward to publisher postback URL if configured
    if (ctx.defaultPostbackUrl) {
      const targetUrl = renderPublisherPostbackUrl(ctx.defaultPostbackUrl, {
        clickId: ctx.clickId,
        payout: (resolvedPayout / 100).toFixed(2),
        offerId: ctx.offerId,
        status: 'pending',
        sub1: ctx.sub1,
        sub2: ctx.sub2,
        sub3: ctx.sub3,
        sub4: ctx.sub4,
        sub5: ctx.sub5,
      });
      const fwdResult = await forwardPublisherPostback(conversionId, targetUrl);
      await pgPool.query(
        `update public.conversions set forwarded_to_publisher = $1 where id = $2`,
        [JSON.stringify(fwdResult), conversionId],
      );
    }

    return reply.code(200).send({ ok: true, conversionId, status: 'pending' });
  };

  app.get('/postback', handler);
  app.post('/postback', handler);
}
