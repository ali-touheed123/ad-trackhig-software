import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { pgPool } from './lib/clients.js';
import { isSafeWebhookUrl, signWebhookPayload } from './lib/security.js';

let app: FastifyInstance;
let ownerToken: string;
let managerToken: string;
let accountId: string;

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const [own, mgr] = await Promise.all([
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'owner@hadicpa.local', password: 'BrandLocal!2026' },
    }),
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'manager@hadicpa.local', password: 'BrandLocal!2026' },
    }),
  ]);
  ownerToken = own.json().accessToken;
  managerToken = mgr.json().accessToken;
  accountId = own.json().user.accountId;
});

afterAll(async () => {
  await app.close();
});

describe('Phase 11: Settings, Security, API Keys & Webhooks', () => {
  it('persists accent color, language, and timezone, and enforces contrast check', async () => {
    const lowContrast = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/brand',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { accentColor: '#fefefe' },
    });
    expect(lowContrast.statusCode).toBe(400);

    const brandPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/brand',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { accentColor: '#1d4ed8' },
    });
    expect(brandPatch.statusCode).toBe(200);
    expect(brandPatch.json().brand.accentColor).toBe('#1d4ed8');

    const prefPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/preferences',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { defaultLanguage: 'ur', defaultTimezone: 'Asia/Karachi' },
    });
    expect(prefPatch.statusCode).toBe(200);
    expect(prefPatch.json().preferences.defaultLanguage).toBe('ur');
    expect(prefPatch.json().preferences.defaultTimezone).toBe('Asia/Karachi');

    // Restore defaults
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/brand',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { accentColor: '#4338CA' },
    });
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings/preferences',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { defaultLanguage: 'en', defaultTimezone: 'America/New_York' },
    });
  });

  it('blocks manager from team/API key mutations and prevents removing the last owner', async () => {
    const mgrCreateKey = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/api-keys',
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { name: 'Forbidden Key', scopes: ['offers:read'] },
    });
    expect(mgrCreateKey.statusCode).toBe(403);

    const teamRes = await app.inject({
      method: 'GET',
      url: '/api/v1/settings/team',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    const owners = (teamRes.json().data as Array<{ id: string; role: string }>).filter(
      (m) => m.role === 'owner',
    );
    expect(owners.length).toBe(1);

    const demoteRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/settings/team/${owners[0]!.id}`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { role: 'manager' },
    });
    expect(demoteRes.statusCode).toBe(400);
    expect(demoteRes.json().error.code).toBe('LAST_OWNER');
  });

  it('authenticates with hashed API key scopes and revokes immediately', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/api-keys',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'CI Read Key', scopes: ['offers:read'], rateLimitPerMin: 100 },
    });
    expect(createRes.statusCode).toBe(201);
    const { apiKey, rawKey } = createRes.json() as { apiKey: { id: string }; rawKey: string };
    expect(rawKey.startsWith('ba_live_')).toBe(true);

    const okRes = await app.inject({
      method: 'GET',
      url: '/api/v1/offers',
      headers: { authorization: `Bearer ${rawKey}` },
    });
    expect(okRes.statusCode).toBe(200);

    const outOfScope = await app.inject({
      method: 'GET',
      url: '/api/v1/finance/summary',
      headers: { authorization: `Bearer ${rawKey}` },
    });
    expect(outOfScope.statusCode).toBe(403);

    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/settings/api-keys/${apiKey.id}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(revokeRes.statusCode).toBe(200);

    const afterRevoke = await app.inject({
      method: 'GET',
      url: '/api/v1/offers',
      headers: { authorization: `Bearer ${rawKey}` },
    });
    expect(afterRevoke.statusCode).toBe(401);

    await pgPool.query(`delete from public.api_keys where id = $1`, [apiKey.id]);
  });

  it('verifies HMAC-SHA256 webhook signatures, blocks SSRF URLs, and prevents IP allowlist lockout', async () => {
    expect(isSafeWebhookUrl('http://127.0.0.1:4000/hook')).toBe(false);
    expect(isSafeWebhookUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeWebhookUrl('https://hooks.example.com/events')).toBe(true);

    const secret = 'whsec_test_secret_123';
    const ts = '1765410000';
    const body = JSON.stringify({ event: 'conversion.approved', amountMinor: 2500 });
    const header = signWebhookPayload(secret, ts, body);

    const expected =
      'sha256=' + crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    expect(header).toBe(expected);

    const lockoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/ip-allowlist',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { cidr: '198.51.100.10/32', label: 'Remote Office' },
    });
    expect(lockoutRes.statusCode).toBe(409);
    expect(lockoutRes.json().error.code).toBe('LOCKOUT_RISK');

    // Verify audit log recorded our settings changes
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/v1/audit-log?entityType=api_key&limit=5',
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.json().data.length).toBeGreaterThanOrEqual(1);
    expect(accountId).toBeTruthy();
  });
});
