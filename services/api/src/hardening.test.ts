import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';

let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const users = [
    ['platform_owner', 'platform@brand.local'],
    ['owner', 'owner@hadicpa.local'],
    ['manager', 'manager@hadicpa.local'],
    ['finance', 'finance@hadicpa.local'],
    ['publisher', 'pub1@hadicpa.local'],
    ['sub_publisher', 'sub1@hadicpa.local'],
  ] as const;

  for (const [role, email] of users) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'BrandLocal!2026' },
    });
    tokens[role] = res.json().accessToken;
  }
});

afterAll(async () => {
  await app.close();
});

describe('Phase 13: Hardening, Role Matrix & Admin Health', () => {
  it('enforces role x endpoint permission matrix across all 6 roles', async () => {
    const matrix: Array<{
      method: 'GET' | 'POST';
      url: string;
      allowed: string[];
      denied: string[];
    }> = [
      {
        method: 'GET',
        url: '/api/v1/admin/health',
        allowed: ['owner'],
        denied: ['platform_owner', 'manager', 'finance', 'publisher', 'sub_publisher'],
      },
      {
        method: 'GET',
        url: '/api/v1/platform/operators',
        allowed: ['platform_owner'],
        denied: ['owner', 'manager', 'finance', 'publisher', 'sub_publisher'],
      },
      {
        method: 'GET',
        url: '/api/v1/finance/summary',
        allowed: ['owner', 'finance'],
        denied: ['platform_owner', 'manager', 'publisher', 'sub_publisher'],
      },
      {
        method: 'GET',
        url: '/api/v1/partner/home',
        allowed: ['publisher', 'sub_publisher'],
        denied: ['platform_owner', 'owner', 'manager', 'finance'],
      },
      {
        method: 'GET',
        url: '/api/v1/partner/balance',
        allowed: ['publisher'],
        denied: ['sub_publisher', 'platform_owner', 'owner', 'manager', 'finance'],
      },
    ];

    for (const row of matrix) {
      for (const role of row.allowed) {
        const res = await app.inject({
          method: row.method,
          url: row.url,
          headers: { authorization: `Bearer ${tokens[role]}` },
        });
        expect(res.statusCode, `${role} should be allowed on ${row.url}`).toBe(200);
      }
      for (const role of row.denied) {
        const res = await app.inject({
          method: row.method,
          url: row.url,
          headers: { authorization: `Bearer ${tokens[role]}` },
        });
        expect(res.statusCode, `${role} should be denied on ${row.url}`).toBe(403);
      }
    }
  });

  it('rejects platform:manage or wildcard scopes when creating tenant API keys', async () => {
    for (const badScope of ['platform:manage', '*']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/settings/api-keys',
        headers: { authorization: `Bearer ${tokens.owner}` },
        payload: { name: 'Bad Scope Key', scopes: [badScope] },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('exposes /admin/health queue depths and service status for owner', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/health',
      headers: { authorization: `Bearer ${tokens.owner}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.services).toEqual({ postgres: true, clickhouse: true, redis: true });
    expect(typeof body.queues.eventsClick).toBe('number');
    expect(typeof body.queues.clickDlq).toBe('number');
  });
});
