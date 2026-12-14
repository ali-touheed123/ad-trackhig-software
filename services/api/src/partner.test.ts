import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { supabaseAdmin } from './lib/supabase.js';

let app: FastifyInstance;
let pubToken: string;
let subToken: string;
let ownerToken: string;
let accountId: string;
let offerId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const [pub, sub, own] = await Promise.all([
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'pub1@hadicpa.local', password: 'BrandLocal!2026' } }),
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'sub1@hadicpa.local', password: 'BrandLocal!2026' } }),
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' } }),
  ]);

  pubToken = pub.json().accessToken;
  subToken = sub.json().accessToken;
  ownerToken = own.json().accessToken;
  accountId = own.json().user.accountId;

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

describe('Phase 9: Publisher Portal & Data Stripping', () => {
  it('never exposes revenue, profit, margin, or network fields in partner API responses', async () => {
    const [homeRes, offersRes, reportsRes] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/partner/home?days=7', headers: { authorization: `Bearer ${pubToken}` } }),
      app.inject({ method: 'GET', url: '/api/v1/partner/offers', headers: { authorization: `Bearer ${pubToken}` } }),
      app.inject({ method: 'GET', url: '/api/v1/partner/reports', headers: { authorization: `Bearer ${pubToken}` } }),
    ]);

    expect(homeRes.statusCode).toBe(200);
    expect(offersRes.statusCode).toBe(200);
    expect(reportsRes.statusCode).toBe(200);

    const combined = JSON.stringify([homeRes.json(), offersRes.json(), reportsRes.json()]);
    for (const forbidden of ['revenueMinor', 'revenue_minor', 'profitMinor', 'marginPct', 'networkId', 'network_id', '"networks"']) {
      expect(combined).not.toContain(forbidden);
    }
  });

  it('blocks sub_publisher from managing sub-publishers or requesting offer access', async () => {
    const subCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/sub-publishers',
      headers: { authorization: `Bearer ${subToken}` },
      payload: { name: 'Forbidden Sub', email: 'forbiddensub@example.com' },
    });
    expect(subCreate.statusCode).toBe(403);

    const reqAccess = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/offers/${offerId}/request-access`,
      headers: { authorization: `Bearer ${subToken}` },
    });
    expect(reqAccess.statusCode).toBe(403);
  });

  it('supports offer access request -> operator approval and notification read receipts', async () => {
    const reqRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/offers/${offerId}/request-access`,
      headers: { authorization: `Bearer ${pubToken}` },
    });
    expect(reqRes.statusCode).toBe(200);

    const listReq = await app.inject({
      method: 'GET',
      url: `/api/v1/offers/${offerId}/requests`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(listReq.statusCode).toBe(200);
    const pubId = listReq.json().data[0]?.publisher_id;
    expect(pubId).toBeDefined();

    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/offers/${offerId}/requests/${pubId}/approve`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(appRes.statusCode).toBe(200);

    const { data: notif } = await supabaseAdmin
      .from('notifications')
      .insert({ account_id: accountId, heading: 'Test Notice', body: 'Hello partner' })
      .select('id')
      .single();

    const readRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/notifications/${notif!.id}/read`,
      headers: { authorization: `Bearer ${pubToken}` },
    });
    expect(readRes.statusCode).toBe(200);

    await supabaseAdmin.from('notifications').delete().eq('id', notif!.id);
  });
});
