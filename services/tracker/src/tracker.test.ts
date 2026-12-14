import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { buildTrackerApp } from './app.js';
import { pgPool, redis } from './lib/clients.js';
import { getOfferTimeParts } from './lib/geoUa.js';
import { forwardPublisherPostback } from './lib/postbackForward.js';
import { clearLocalRulesCache } from './lib/rulesCache.js';

let app: FastifyInstance;
let accountId: string;
let networkNoDupId: string;
let networkDupId: string;
let publisherId: string;
let publisherPublicId: string;

beforeAll(async () => {
  app = await buildTrackerApp();
  await app.ready();

  const acctRes = await pgPool.query(
    `select id from public.accounts where display_code = 'TEN-101' limit 1`,
  );
  accountId = acctRes.rows[0].id;

  const netNoDup = await pgPool.query(
    `insert into public.networks (account_id, display_code, name, software_type, allow_duplicate_conversions)
     values ($1, $2, 'Test NoDup', 'Custom', false) returning id`,
    [accountId, `NET-T1-${Date.now()}`],
  );
  networkNoDupId = netNoDup.rows[0].id;

  const netDup = await pgPool.query(
    `insert into public.networks (account_id, display_code, name, software_type, allow_duplicate_conversions)
     values ($1, $2, 'Test Dup', 'Custom', true) returning id`,
    [accountId, `NET-T2-${Date.now()}`],
  );
  networkDupId = netDup.rows[0].id;

  const pubRes = await pgPool.query(
    `select id, public_id from public.publishers where account_id = $1 and status = 'active' limit 1`,
    [accountId],
  );
  publisherId = pubRes.rows[0].id;
  publisherPublicId = pubRes.rows[0].public_id;
});

afterAll(async () => {
  await pgPool.query(`delete from public.networks where id in ($1, $2)`, [networkNoDupId, networkDupId]);
  await app.close();
});

async function createTestOffer(overrides: Record<string, unknown> = {}) {
  const publicId = `ofr_test_${nanoid(8)}`;
  const displayCode = `OFR-T-${nanoid(6)}`;
  const res = await pgPool.query(
    `insert into public.offers (
      account_id, public_id, display_code, name, status, network_id,
      default_url, revenue_minor, payout_minor, currency, timezone, days,
      expires_at, referrer, caps, fallback_url, access_mode
    ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'USD',$10,$11,$12,$13,$14,$15,$16)
    returning id, public_id`,
    [
      accountId,
      publicId,
      displayCode,
      overrides.name ?? 'Tracker Test Offer',
      overrides.status ?? 'active',
      overrides.networkId ?? networkNoDupId,
      overrides.defaultUrl ?? 'https://advertiser.example.com/lp?c={aff_click_id}',
      overrides.revenueMinor ?? 4000,
      overrides.payoutMinor ?? 2500,
      overrides.timezone ?? 'America/New_York',
      overrides.days ?? ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      overrides.expiresAt ?? null,
      overrides.referrer ?? 'direct',
      JSON.stringify(overrides.caps ?? { daily: 0, weekly: 0, monthly: 0, total: 0 }),
      overrides.fallbackUrl ?? '',
      overrides.accessMode ?? 'open',
    ],
  );
  clearLocalRulesCache();
  return res.rows[0] as { id: string; public_id: string };
}

describe('Phase 4: Tracker, Caps, Fraud, Referrer, Postback & Ingest', () => {
  it('enforces weekday schedule in offer timezone and expiry', async () => {
    const today = getOfferTimeParts(new Date(), 'America/New_York').weekday;
    const otherDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].filter((d) => d !== today);

    const offWeekday = await createTestOffer({ days: otherDays });
    const r1 = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offWeekday.public_id}&p=${publisherPublicId}`,
    });
    expect(r1.statusCode).toBe(403);

    const offExpired = await createTestOffer({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const r2 = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offExpired.public_id}&p=${publisherPublicId}`,
    });
    expect(r2.statusCode).toBe(410);

    await pgPool.query(`delete from public.offers where id in ($1, $2)`, [offWeekday.id, offExpired.id]);
  });

  it('enforces daily cap and redirects to fallbackUrl', async () => {
    const offer = await createTestOffer({
      caps: { daily: 2, weekly: 0, monthly: 0, total: 0 },
      fallbackUrl: 'https://fallback.example.com/',
    });

    const r1 = await app.inject({ method: 'GET', url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}` });
    const r2 = await app.inject({ method: 'GET', url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}` });
    const r3 = await app.inject({ method: 'GET', url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}` });

    expect(r1.statusCode).toBe(302);
    expect(r2.statusCode).toBe(302);
    expect(r3.statusCode).toBe(302);
    expect(r3.headers.location).toBe('https://fallback.example.com/');

    await pgPool.query(`delete from public.offers where id = $1`, [offer.id]);
  });

  it('serves referrer bounce page unless publisher is on exclusion list', async () => {
    const offer = await createTestOffer({ referrer: 'facebook' });
    const rBounce = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}`,
    });
    expect(rBounce.statusCode).toBe(200);
    expect(rBounce.body).toContain('facebook.com');

    await pgPool.query(
      `insert into public.referrer_exclusions (account_id, publisher_id) values ($1, $2)
       on conflict do nothing`,
      [accountId, publisherId],
    );
    await redis.del(`rules:account:${accountId}`);
    clearLocalRulesCache();

    const rDirect = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}`,
    });
    expect(rDirect.statusCode).toBe(302);

    await pgPool.query(
      `delete from public.referrer_exclusions where account_id = $1 and publisher_id = $2`,
      [accountId, publisherId],
    );
    await redis.del(`rules:account:${accountId}`);
    await pgPool.query(`delete from public.offers where id = $1`, [offer.id]);
  });

  it('handles duplicate postbacks (off vs on) and unknown click id', async () => {
    const unknown = await app.inject({ method: 'GET', url: '/postback?c=clk_does_not_exist' });
    expect(unknown.statusCode).toBe(404);

    // allow_duplicate_conversions = false
    const offerNoDup = await createTestOffer({ networkId: networkNoDupId });
    const click1 = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offerNoDup.public_id}&p=${publisherPublicId}`,
    });
    const clkId1 = String(click1.headers.location).match(/clk_[A-Za-z0-9_-]+/)![0];

    const pb1 = await app.inject({ method: 'GET', url: `/postback?c=${clkId1}` });
    const pb2 = await app.inject({ method: 'GET', url: `/postback?c=${clkId1}` });
    expect(pb1.statusCode).toBe(200);
    expect(pb1.json().duplicate).toBeUndefined();
    expect(pb2.statusCode).toBe(200);
    expect(pb2.json().duplicate).toBe(true);

    // allow_duplicate_conversions = true
    const offerDup = await createTestOffer({ networkId: networkDupId });
    const click2 = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offerDup.public_id}&p=${publisherPublicId}`,
    });
    const clkId2 = String(click2.headers.location).match(/clk_[A-Za-z0-9_-]+/)![0];

    const pb3 = await app.inject({ method: 'GET', url: `/postback?c=${clkId2}` });
    const pb4 = await app.inject({ method: 'GET', url: `/postback?c=${clkId2}` });
    expect(pb3.json().conversionId).toBeDefined();
    expect(pb4.json().conversionId).toBeDefined();
    expect(pb4.json().conversionId).not.toBe(pb3.json().conversionId);

    await pgPool.query(`delete from public.conversions where click_id in ($1, $2)`, [clkId1, clkId2]);
    await pgPool.query(`delete from public.offers where id in ($1, $2)`, [offerNoDup.id, offerDup.id]);
  });

  it('blocks SSRF targets on publisher postback forwarding and recovers cold Redis cache', async () => {
    const ssrfRes = await forwardPublisherPostback('conv_test', 'http://127.0.0.1:9999/pb');
    expect(ssrfRes.status).toBe('blocked');
    expect(ssrfRes.error).toContain('SSRF_BLOCKED');

    // Cold cache test
    const offer = await createTestOffer();
    await redis.del(`rules:offer:${offer.public_id}`);
    clearLocalRulesCache();

    const click = await app.inject({
      method: 'GET',
      url: `/go-go?o=${offer.public_id}&p=${publisherPublicId}`,
    });
    expect(click.statusCode).toBe(302);
    const repopulated = await redis.get(`rules:offer:${offer.public_id}`);
    expect(repopulated).not.toBeNull();

    // Verify healthz reports ok
    const health = await app.inject({ method: 'GET', url: '/healthz' });
    expect(health.statusCode).toBe(200);
    expect(health.json().ok).toBe(true);

    await pgPool.query(`delete from public.offers where id = $1`, [offer.id]);
  });
});
