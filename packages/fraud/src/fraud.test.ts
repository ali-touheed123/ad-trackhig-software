import { describe, expect, it } from 'vitest';
import {
  CidrIpIntel,
  HttpIpIntel,
  evaluateClickFraud,
  evaluateConversionFraud,
} from './index.js';

describe('@brand-analytics/fraud', () => {
  it('flags proxy CIDR and bots, and respects allowlist', async () => {
    const resProxy = await evaluateClickFraud({
      ip: '198.51.100.42',
      userAgent: 'Mozilla/5.0 Chrome/131.0',
      country: 'US',
      offerCountries: ['US'],
      proxyCheckEnabled: true,
      ipClicksPerMinute: 1,
      isDuplicateIp: false,
    });
    expect(resProxy.reasons).toContain('proxy_ip');
    expect(resProxy.decision).toBe('hold');

    const resAllow = await evaluateClickFraud({
      ip: '198.51.100.42',
      userAgent: 'curl/8.0',
      country: 'US',
      offerCountries: ['US'],
      proxyCheckEnabled: true,
      ipClicksPerMinute: 1,
      isDuplicateIp: false,
      allowlistIps: ['198.51.100.42'],
    });
    expect(resAllow.score).toBe(0);
    expect(resAllow.decision).toBe('allow');
  });

  it('HttpIpIntel falls back to CidrIpIntel when endpoint is unreachable', async () => {
    const intel = new HttpIpIntel({
      apiUrl: 'http://127.0.0.1:1/ip/{ip}',
      timeoutMs: 100,
      fallback: new CidrIpIntel(['198.51.100.0/24'], []),
    });
    const r = await intel.lookup('198.51.100.5');
    expect(r.isProxy).toBe(true);
  });

  it('flags short CTIT (<15s) on conversion fraud check', () => {
    const conv = evaluateConversionFraud({
      ctitSeconds: 4,
      clickFraudScore: 0.1,
      clickFraudReasons: [],
    });
    expect(conv.reasons).toContain('short_ctit');
    expect(conv.holdForReview).toBe(true);
  });
});
