import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';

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

describe('Phase 3: Networks, Domains, Offers CRUD & CSV Import', () => {
  it('creates a network and retrieves its postback template', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/networks',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: `Test Network ${Date.now()}`,
        softwareType: 'Everflow',
        allowDuplicateConversions: false,
        payoutType: 'CPA',
        defaultCurrency: 'USD',
        holdDays: 14,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const netId = createRes.json().network.id;

    const tplRes = await app.inject({
      method: 'GET',
      url: `/api/v1/networks/${netId}/postback-template`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(tplRes.statusCode).toBe(200);
    expect(tplRes.json().template.software_type).toBe('Everflow');

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/networks/${netId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
  });

  it('adds a domain and runs DNS verification check', async () => {
    const domainName = `test-${Date.now()}.nonexistent.invalid`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/domains',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: domainName },
    });
    expect(createRes.statusCode).toBe(201);
    const domainId = createRes.json().domain.id;

    const checkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/domains/${domainId}/check-dns`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(checkRes.statusCode).toBe(200);
    expect(checkRes.json().domain.status).toBe('failing');
    expect(checkRes.json().dns.expectedIp).toBeDefined();

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/domains/${domainId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
  });

  it('creates an offer with caps & per-device URLs, tests click, and bulk pauses/enables', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/offers',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: {
        name: 'Auto Quote Per-Device Offer',
        defaultUrl: 'https://example.com/default',
        overridePerDevice: true,
        deviceUrls: {
          pc: 'https://example.com/pc',
          ios: 'https://example.com/ios',
        },
        revenueMinor: 4500,
        payoutMinor: 3000,
        caps: { daily: 250, weekly: 1000, monthly: 0, total: 0 },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const offerId = createRes.json().offer.id;

    const testClick = await app.inject({
      method: 'POST',
      url: `/api/v1/offers/${offerId}/test-click`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(testClick.statusCode).toBe(200);
    expect(testClick.json().destinations.pc).toBe('https://example.com/pc');
    expect(testClick.json().destinations.ios).toBe('https://example.com/ios');
    expect(testClick.json().destinations.android).toBe('https://example.com/default');

    // Bulk pause & undo (enable)
    const bulkPause = await app.inject({
      method: 'POST',
      url: '/api/v1/offers/bulk',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { ids: [offerId], action: 'pause' },
    });
    expect(bulkPause.statusCode).toBe(200);

    const bulkEnable = await app.inject({
      method: 'POST',
      url: '/api/v1/offers/bulk',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { ids: [offerId], action: 'enable' },
    });
    expect(bulkEnable.statusCode).toBe(200);

    await app.inject({
      method: 'DELETE',
      url: `/api/v1/offers/${offerId}`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
  });

  it('imports a 10-row CSV with 2 bad rows and reports per-row errors', async () => {
    const csvLines = [
      'name,defaultUrl,vertical,countries,revenueMinor,payoutMinor,status',
      'CSV Offer 1,https://example.com/1,Insurance,US,3500,2200,active',
      'CSV Offer 2,https://example.com/2,Insurance,US,3500,2200,active',
      'CSV Offer 3,not-a-valid-url,Insurance,US,3500,2200,active', // bad URL
      'CSV Offer 4,https://example.com/4,Insurance,US,3500,2200,active',
      'CSV Offer 5,https://example.com/5,Insurance,US,3500,2200,active',
      'X,https://example.com/6,Insurance,US,3500,2200,active', // name too short (<2)
      'CSV Offer 7,https://example.com/7,Insurance,US,3500,2200,active',
      'CSV Offer 8,https://example.com/8,Insurance,US,3500,2200,active',
      'CSV Offer 9,https://example.com/9,Insurance,US,3500,2200,active',
      'CSV Offer 10,https://example.com/10,Insurance,US,3500,2200,active',
    ].join('\n');

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/v1/offers/import',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { csvText: csvLines },
    });
    expect(importRes.statusCode).toBe(200);
    const body = importRes.json();
    expect(body.totalRows).toBe(10);
    expect(body.validCount).toBe(8);
    expect(body.errorCount).toBe(2);
    expect(body.errors).toHaveLength(2);
    expect(body.createdIds).toHaveLength(8);

    // Cleanup created offers
    await app.inject({
      method: 'POST',
      url: '/api/v1/offers/bulk',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { ids: body.createdIds, action: 'delete' },
    });
  });

  it('authorizes registered active domains and rejects unknown domains on /internal/caddy-allow', async () => {
    const okRes = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/caddy-allow?domain=go.hadicpa.local',
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().allow).toBe(true);

    const denyRes = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/caddy-allow?domain=unregistered.example.com',
    });
    expect(denyRes.statusCode).toBe(403);
    expect(denyRes.json().allow).toBe(false);
  });
});
