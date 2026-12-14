import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { pgPool } from './lib/clients.js';

let app: FastifyInstance;
let ownerToken: string;
let managerToken: string;
let pubToken: string;
let subToken: string;
let accountId: string;
let publisherId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const [own, mgr, pub, sub] = await Promise.all([
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' } }),
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'manager@hadicpa.local', password: 'BrandLocal!2026' } }),
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'pub1@hadicpa.local', password: 'BrandLocal!2026' } }),
    app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'sub1@hadicpa.local', password: 'BrandLocal!2026' } }),
  ]);

  ownerToken = own.json().accessToken;
  managerToken = mgr.json().accessToken;
  pubToken = pub.json().accessToken;
  subToken = sub.json().accessToken;
  accountId = own.json().user.accountId;
  publisherId = pub.json().user.publisherId;
});

afterAll(async () => {
  await app.close();
});

describe('Phase 8: Finance, Append-Only Ledger & Partner Payments', () => {
  it('enforces RBAC: manager blocked from /finance and sub_publisher blocked from /partner/balance', async () => {
    const mgrRes = await app.inject({
      method: 'GET',
      url: '/api/v1/finance/summary',
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(mgrRes.statusCode).toBe(403);

    const subRes = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/balance',
      headers: { authorization: `Bearer ${subToken}` },
    });
    expect(subRes.statusCode).toBe(403);
  });

  it('rejects UPDATE and DELETE on append-only ledger_entries', async () => {
    const adjRes = await app.inject({
      method: 'POST',
      url: '/api/v1/finance/adjustments',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { publisherId, amountMinor: 1000, reason: 'Trigger test' },
    });
    expect(adjRes.statusCode).toBe(201);
    const entryId = adjRes.json().entry.id;

    await expect(
      pgPool.query(`update public.ledger_entries set amount_minor = 999999 where id = $1`, [entryId]),
    ).rejects.toThrow(/append-only/);

    await expect(
      pgPool.query(`delete from public.ledger_entries where id = $1`, [entryId]),
    ).rejects.toThrow(/append-only/);

    // Offset with negative adjustment so test leaves net 0 balance
    await app.inject({
      method: 'POST',
      url: '/api/v1/finance/adjustments',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { publisherId, amountMinor: -1000, reason: 'Trigger test offset' },
    });
  });

  it('runs end-to-end payout flow: credit -> encrypted method -> request -> batch -> CSV -> reconcile', async () => {
    // 1. Credit publisher $150.00 (15000 minor)
    const adj = await app.inject({
      method: 'POST',
      url: '/api/v1/finance/adjustments',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { publisherId, amountMinor: 15000, reason: 'Phase 8 test credit' },
    });
    expect(adj.statusCode).toBe(201);

    // 2. Publisher saves ACH payout method (encrypted at rest, masked in response)
    const pmRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/partner/payout-method',
      headers: { authorization: `Bearer ${pubToken}` },
      payload: {
        type: 'ach',
        accountHolder: 'Pub One LLC',
        destination: '000123458824',
        routingOrSwift: '121000358',
      },
    });
    expect(pmRes.statusCode).toBe(200);
    expect(pmRes.json().payoutMethod.masked).toBe('••••8824');

    // 3. Publisher requests payout
    const reqRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/payout-requests',
      headers: { authorization: `Bearer ${pubToken}` },
      payload: {},
    });
    expect(reqRes.statusCode).toBe(201);

    // 4. Operator runs payout batch -> CSV generated, balance drops
    const batchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/finance/payout-batches',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { publisherIds: [publisherId], preview: false },
    });
    expect(batchRes.statusCode).toBe(201);
    expect(batchRes.json().csvContent).toContain('••••8824');

    const balAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/balance',
      headers: { authorization: `Bearer ${pubToken}` },
    });
    expect(balAfter.json().availableMinor).toBe(0);

    // 5. Reconcile reports 0 mismatches
    const recRes = await app.inject({
      method: 'POST',
      url: '/api/v1/finance/reconcile',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {},
    });
    expect(recRes.statusCode).toBe(200);
    expect(recRes.json().mismatches).toBe(0);
    expect(accountId).toBeDefined();
  });
});
