import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { supabaseAdmin } from './lib/supabase.js';

let app: FastifyInstance;
let ownerToken: string;
let accountId: string;
let publisherId: string;
let offerId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' },
  });
  ownerToken = res.json().accessToken;
  accountId = res.json().user.accountId;

  const { data: pub } = await supabaseAdmin
    .from('publishers')
    .select('id')
    .eq('account_id', accountId)
    .limit(1)
    .single();
  publisherId = pub!.id;

  const { data: ofr } = await supabaseAdmin
    .from('offers')
    .select('id')
    .eq('account_id', accountId)
    .limit(1)
    .single();
  offerId = ofr!.id;
});

afterAll(async () => {
  await app.close();
});

describe('Phase 7: Publishers, Payout Overrides, Impersonation & Plan Limits', () => {
  it('blocks creating a publisher past the plan publisherLimit', async () => {
    const { data: acct } = await supabaseAdmin
      .from('accounts')
      .select('plan_id')
      .eq('id', accountId)
      .single();
    const { data: starterPlan } = await supabaseAdmin
      .from('plans')
      .upsert(
        {
          name: 'StarterTest',
          price_minor: 9900,
          currency: 'USD',
          monthly_click_quota: 100000,
          publisher_limit: 2,
        },
        { onConflict: 'name' },
      )
      .select('id')
      .single();

    await supabaseAdmin.from('accounts').update({ plan_id: starterPlan!.id }).eq('id', accountId);
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/publishers',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          name: 'Blocked Pub',
          email: `blocked_${Date.now()}@example.com`,
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('PLAN_LIMIT_REACHED');
    } finally {
      await supabaseAdmin.from('accounts').update({ plan_id: acct!.plan_id }).eq('id', accountId);
    }
  });

  it('rejects duplicate publisher email within the account', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/publishers',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: 'Duplicate Pub',
        email: 'pub1@hadicpa.local',
      },
    });
    expect(res.statusCode).toBe(409);
  });

  it('updates payout overrides and audits login-as impersonation', async () => {
    const rateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/publishers/${publisherId}/payout-rates`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        rates: [{ offerId, payoutOverrideMinor: 3100 }],
      },
    });
    expect(rateRes.statusCode).toBe(200);

    const impRes = await app.inject({
      method: 'POST',
      url: `/api/v1/publishers/${publisherId}/login-as`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(impRes.statusCode).toBe(200);
    expect(impRes.json().impersonatedBy).toBe('owner@hadicpa.local');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${impRes.json().accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().impersonatedBy).toBe('owner@hadicpa.local');

    // Reset override
    await app.inject({
      method: 'PUT',
      url: `/api/v1/publishers/${publisherId}/payout-rates`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { rates: [{ offerId, payoutOverrideMinor: null }] },
    });
  });
});
