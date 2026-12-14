import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { pgPool, redis } from './lib/clients.js';
import { supabaseAdmin } from './lib/supabase.js';

let app: FastifyInstance;
let platformToken: string;
let ownerToken: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const [plat, own] = await Promise.all([
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'platform@brand.local', password: 'BrandLocal!2026' },
    }),
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' },
    }),
  ]);

  platformToken = plat.json().accessToken;
  ownerToken = own.json().accessToken;
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('Phase 12: Platform Owner Area & Quota Enforcement', () => {
  it('restricts /platform/* to platform_owner role only', async () => {
    const blocked = await app.inject({
      method: 'GET',
      url: '/api/v1/platform/operators',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(blocked.statusCode).toBe(403);

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/v1/platform/operators',
      headers: { authorization: `Bearer ${platformToken}` },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().summary.activeOperators).toBeGreaterThanOrEqual(1);
    expect(allowed.json().summary.mrrMinor).toBeGreaterThanOrEqual(0);
  });

  it('creates plan & operator, checks 90% quota warning, suspends/reactivates, and handles invoices', async () => {
    const suffix = Date.now();
    const planRes = await app.inject({
      method: 'POST',
      url: '/api/v1/platform/plans',
      headers: { authorization: `Bearer ${platformToken}` },
      payload: {
        name: `TestScale-${suffix}`,
        priceMinor: 29900,
        monthlyClickQuota: 1000,
        domainLimit: 1,
        publisherLimit: 5,
        quotaBehavior: 'stop',
      },
    });
    expect(planRes.statusCode).toBe(201);
    const planId = planRes.json().plan.id as string;

    const opEmail = `op-${suffix}@example.com`;
    const opRes = await app.inject({
      method: 'POST',
      url: '/api/v1/platform/operators',
      headers: { authorization: `Bearer ${platformToken}` },
      payload: {
        name: `Test Tenant ${suffix}`,
        ownerName: 'Test Owner',
        ownerEmail: opEmail,
        ownerPassword: 'BrandLocal!2026',
        planId,
        status: 'active',
      },
    });
    expect(opRes.statusCode).toBe(201);
    const opId = opRes.json().operator.id as string;
    const ownerUserId = opRes.json().owner.id as string;

    try {
      // New operator owner can log in and view /settings/plan
      const opLogin = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: opEmail, password: 'BrandLocal!2026' },
      });
      expect(opLogin.statusCode).toBe(200);
      const opToken = opLogin.json().accessToken as string;

      // Simulate 90% monthly click quota reached
      const now = new Date();
      const yyyymm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      await redis.set(`quota:clicks:${opId}:${yyyymm}`, '900', 'EX', 300);

      const selfPlan = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/plan',
        headers: { authorization: `Bearer ${opToken}` },
      });
      expect(selfPlan.statusCode).toBe(200);
      expect(selfPlan.json().plan.quotaPct).toBe(90);
      expect(selfPlan.json().plan.quotaWarning).toBe(true);

      // Suspend operator -> blocks panel access and sets Redis suspended status
      const susp = await app.inject({
        method: 'POST',
        url: `/api/v1/platform/operators/${opId}/suspend`,
        headers: { authorization: `Bearer ${platformToken}` },
        payload: { reason: 'Non-payment test' },
      });
      expect(susp.statusCode).toBe(200);
      expect(await redis.get(`account:status:${opId}`)).toBe('suspended');

      const blockedPanel = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/plan',
        headers: { authorization: `Bearer ${opToken}` },
      });
      expect(blockedPanel.statusCode).toBe(403);
      expect(blockedPanel.json().error.code).toBe('ACCOUNT_SUSPENDED');

      // Reactivate restores access
      const reactivate = await app.inject({
        method: 'POST',
        url: `/api/v1/platform/operators/${opId}/reactivate`,
        headers: { authorization: `Bearer ${platformToken}` },
        payload: {},
      });
      expect(reactivate.statusCode).toBe(200);

      const restoredPanel = await app.inject({
        method: 'GET',
        url: '/api/v1/settings/plan',
        headers: { authorization: `Bearer ${opToken}` },
      });
      expect(restoredPanel.statusCode).toBe(200);

      // Generate monthly invoice, mark paid, export CSV
      const genRes = await app.inject({
        method: 'POST',
        url: '/api/v1/platform/invoices/generate',
        headers: { authorization: `Bearer ${platformToken}` },
        payload: {},
      });
      expect(genRes.statusCode).toBe(200);

      const invList = await app.inject({
        method: 'GET',
        url: `/api/v1/platform/operators/${opId}`,
        headers: { authorization: `Bearer ${platformToken}` },
      });
      const invId = invList.json().invoices[0].id as string;

      const paidRes = await app.inject({
        method: 'POST',
        url: `/api/v1/platform/invoices/${invId}/mark-paid`,
        headers: { authorization: `Bearer ${platformToken}` },
        payload: { method: 'bank_transfer', reference: `WIRE-${suffix}` },
      });
      expect(paidRes.statusCode).toBe(200);
      expect(paidRes.json().invoice.status).toBe('paid');

      const csvRes = await app.inject({
        method: 'GET',
        url: '/api/v1/platform/invoices/export',
        headers: { authorization: `Bearer ${platformToken}` },
      });
      expect(csvRes.statusCode).toBe(200);
      expect(csvRes.headers['content-type']).toContain('text/csv');
    } finally {
      await redis.del(`account:status:${opId}`).catch(() => undefined);
      await pgPool.query(`delete from public.accounts where id = $1`, [opId]);
      await pgPool.query(`delete from public.plans where id = $1`, [planId]);
      await supabaseAdmin.auth.admin.deleteUser(ownerUserId).catch(() => undefined);
    }
  });
});
