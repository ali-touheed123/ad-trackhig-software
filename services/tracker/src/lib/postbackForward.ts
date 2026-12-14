import dns from 'node:dns/promises';
import net from 'node:net';
import { redis } from './clients.js';

function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '::1' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('SSRF_BLOCKED: unsupported protocol');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('SSRF_BLOCKED: internal hostname');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('SSRF_BLOCKED: private IP');
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.some((r) => isPrivateIp(r.address))) {
    throw new Error('SSRF_BLOCKED: resolved private IP');
  }
  return parsed;
}

export function renderPublisherPostbackUrl(
  templateUrl: string,
  vars: {
    clickId: string;
    payout: string;
    offerId: string;
    status: string;
    sub1?: string;
    sub2?: string;
    sub3?: string;
    sub4?: string;
    sub5?: string;
  },
): string {
  return templateUrl
    .replaceAll('{click_id}', encodeURIComponent(vars.clickId))
    .replaceAll('{payout}', encodeURIComponent(vars.payout))
    .replaceAll('{offer_id}', encodeURIComponent(vars.offerId))
    .replaceAll('{status}', encodeURIComponent(vars.status))
    .replaceAll('{sub1}', encodeURIComponent(vars.sub1 ?? ''))
    .replaceAll('{sub2}', encodeURIComponent(vars.sub2 ?? ''))
    .replaceAll('{sub3}', encodeURIComponent(vars.sub3 ?? ''))
    .replaceAll('{sub4}', encodeURIComponent(vars.sub4 ?? ''))
    .replaceAll('{sub5}', encodeURIComponent(vars.sub5 ?? ''));
}

export async function forwardPublisherPostback(
  conversionId: string,
  targetUrl: string,
  attempt = 1,
): Promise<{ status: 'sent' | 'failed' | 'blocked'; httpCode: number | null; error?: string; at: string }> {
  const at = new Date().toISOString();
  try {
    const safeUrl = await assertSafeExternalUrl(targetUrl);
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      return { status: 'sent', httpCode: res.status, at };
    }
    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('SSRF_BLOCKED')) {
      return { status: 'blocked', httpCode: null, error: msg, at };
    }
    if (attempt < 3) {
      const delayMs = attempt * 15_000;
      await redis.zadd(
        'queue:postback_retry',
        Date.now() + delayMs,
        JSON.stringify({ conversionId, targetUrl, attempt: attempt + 1 }),
      );
    }
    return { status: 'failed', httpCode: null, error: msg, at };
  }
}
