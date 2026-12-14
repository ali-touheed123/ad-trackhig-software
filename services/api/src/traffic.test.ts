import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { pgPool } from './lib/clients.js';

let app: FastifyInstance;
let managerToken: string;
let _financeToken: string;
let publisherToken: string;
let accountId: string;
let offerId: string;
let publisherId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const [mgr, fin, pub] = await Promise.all([
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'manager@hadicpa.local', password: 'BrandLocal!2026' },
    }),
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'finance@hadicpa.local', password: 'BrandLocal!2026' },
    }),
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'pub1@hadicpa.local', password: 'BrandLocal!2026' },
    }),
  ]);

  managerToken = mgr.json().accessToken;
  _financeToken = fin.json().accessToken;
  publisherToken = pub.json().accessToken;
  accountId = mgr.json().user.accountId;

  const ofr = await pgPool.query(
    `select id from public.offers where account_id = $1 limit 1`,
    [accountId],
  );
  offerId = ofr.rows[0].id;
  const pubRow = await pgPool.query(
    `select id from public.publishers where account_id = $1 limit 1`,
    [accountId],
  );
  publisherId = pubRow.rows[0].id;
});

afterAll(async () => {
  await app.close();
});

describe('Phase 5: Clicks Log, Conversion Review Queue & Ledger', () => {
  it('enforces RBAC: publisher cannot access clicks or conversion review', async () => {
    const cRes = await app.inject({
      method: 'GET',
      url: '/api/v1/conversions',
      headers: { authorization: `Bearer ${publisherToken}` },
    });
    expect(cRes.statusCode).toBe(403);

    const kRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clicks',
      headers: { authorization: `Bearer ${publisherToken}` },
    });
    expect(kRes.statusCode).toBe(403);
  });

  it('lists clicks from ClickHouse and publisher activity', async () => {
    const clicksRes = await app.inject({
      method: 'GET',
      url: '/api/v1/clicks?pageSize=10',
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(clicksRes.statusCode).toBe(200);
    expect(Array.isArray(clicksRes.json().data)).toBe(true);

    const actRes = await app.inject({
      method: 'GET',
      url: '/api/v1/traffic/publisher-activity',
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(actRes.statusCode).toBe(200);
    expect(actRes.json().data.length).toBeGreaterThan(0);
  });

  it('validates conversion state machine and writes ledger entries on approve & reverse', async () => {
    const clkId = `clk_p5_${Date.now()}`;
    const ins = await pgPool.query(
      `insert into public.conversions (account_id, click_id, offer_id, publisher_id, status, revenue_minor, payout_minor)
       values ($1, $2, $3, $4, 'pending', 3500, 2200) returning id`,
      [accountId, clkId, offerId, publisherId],
    );
    const convId = ins.rows[0].id;

    // Invalid transition: pending -> reversed must fail with 409
    const badRev = await app.inject({
      method: 'POST',
      url: '/api/v1/conversions/bulk',
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { ids: [convId], action: 'reverse', reasonCode: 'Network reversal' },
    });
    expect(badRev.statusCode).toBe(409);

    // Valid: pending -> approved writes +2200 ledger entry
    const approveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/conversions/bulk',
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { ids: [convId], action: 'approve', reasonCode: 'Approved — verified' },
    });
    expect(approveRes.statusCode).toBe(200);

    // Valid: approved -> reversed writes -2200 ledger entry (net 0)
    const revRes = await app.inject({
      method: 'POST',
      url: '/api/v1/conversions/bulk',
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { ids: [convId], action: 'reverse', reasonCode: 'Network reversal' },
    });
    expect(revRes.statusCode).toBe(200);

    const ledgerRes = await pgPool.query(
      `select type, amount_minor from public.ledger_entries where ref_id = $1`,
      [convId],
    );
    expect(ledgerRes.rowCount).toBe(2);
    const net = ledgerRes.rows.reduce((sum, r) => sum + Number(r.amount_minor), 0);
    expect(net).toBe(0);

    await pgPool.query(`delete from public.conversions where id = $1`, [convId]);
  });
});
