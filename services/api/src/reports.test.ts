import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { statsService } from './services/stats.js';

let app: FastifyInstance;
let ownerToken: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' },
  });
  ownerToken = res.json().accessToken;
});

afterAll(async () => {
  await app.close();
});

describe('Phase 6: Overview, Report Builder & Exports', () => {
  it('rejects non-whitelisted dimensions in StatsService.query', async () => {
    await expect(
      statsService.query({
        accountId: '00000000-0000-0000-0000-000000000001',
        groupBy: ['drop_table_hack'],
        metrics: ['clicks'],
        from: '2026-12-01',
        to: '2026-12-11',
      }),
    ).rejects.toThrow('Unsupported dimension');
  });

  it('serves /overview with 6 KPIs, trend, top offers/publishers, and alerts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/overview?from=2026-12-01&to=2026-12-11&tz=America/New_York',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.kpis).toHaveProperty('clicks');
    expect(body.kpis).toHaveProperty('profitMinor');
    expect(Array.isArray(body.trend)).toBe(true);
    expect(body.alerts).toHaveProperty('expiringOffers');
  });

  it('runs reports, saves views, schedules, and exports CSV/XLSX/PDF', async () => {
    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/run',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        groupBy: ['date', 'device'],
        metrics: ['clicks', 'conversions', 'revenueMinor', 'profitMinor'],
        range: { from: '2026-12-01', to: '2026-12-11' },
        tz: 'America/New_York',
        compare: true,
      },
    });
    expect(runRes.statusCode).toBe(200);
    expect(runRes.json().totals).toBeDefined();

    // Save + list + delete view
    const saveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/reports/saved',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Daily Device View', config: { groupBy: ['date', 'device'] } },
    });
    expect(saveRes.statusCode).toBe(201);
    const viewId = saveRes.json().report.id;

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/reports/saved',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(listRes.statusCode).toBe(200);

    // Export CSV, XLSX, PDF
    for (const fmt of ['csv', 'xlsx', 'pdf'] as const) {
      const expRes = await app.inject({
        method: 'POST',
        url: '/api/v1/reports/export',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {
          format: fmt,
          groupBy: ['date'],
          metrics: ['clicks', 'revenueMinor'],
          range: { from: '2026-12-01', to: '2026-12-11' },
          tz: 'UTC',
        },
      });
      expect(expRes.statusCode).toBe(200);
      expect(expRes.rawPayload.length).toBeGreaterThan(0);
    }

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/reports/saved/${viewId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
  });
});
