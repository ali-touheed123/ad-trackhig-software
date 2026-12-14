import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const mac = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

export function normalizeIp(rawIp: string): string {
  const trimmed = rawIp.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  if (trimmed === '::1') {
    return '127.0.0.1';
  }
  return trimmed;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

export function ipMatchesCidr(rawIp: string, rawCidr: string): boolean {
  const ip = normalizeIp(rawIp);
  const cidr = rawCidr.trim();
  if (!cidr.includes('/')) {
    return ip === normalizeIp(cidr);
  }
  const [netStr, prefixStr] = cidr.split('/');
  if (!netStr || !prefixStr) return false;
  const prefix = Number(prefixStr);
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(normalizeIp(netStr));
  if (ipInt === null || netInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIPv4(host)) {
    const int = ipv4ToInt(host);
    if (int === null) return true;
    const first = (int >>> 24) & 0xff;
    const second = (int >>> 16) & 0xff;
    if (first === 10) return true; // 10.0.0.0/8
    if (first === 127) return true; // 127.0.0.0/8
    if (first === 0) return true; // 0.0.0.0/8
    if (first === 169 && second === 254) return true; // 169.254.0.0/16 metadata
    if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12
    if (first === 192 && second === 168) return true; // 192.168.0.0/16
    if (first === 100 && second >= 64 && second <= 127) return true; // CGNAT
  }
  if (net.isIPv6(host)) {
    const lower = host.toLowerCase();
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

export function isSafeWebhookUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (isPrivateOrBlockedHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function assertSafeWebhookUrl(urlStr: string): Promise<boolean> {
  if (!isSafeWebhookUrl(urlStr)) return false;
  try {
    const u = new URL(urlStr);
    if (net.isIP(u.hostname)) return true;
    const resolved = await dns.lookup(u.hostname, { all: true });
    if (resolved.length === 0) return false;
    return !resolved.some((r) => isPrivateOrBlockedHost(r.address));
  } catch {
    return false;
  }
}

export function checkHexContrastAgainstWhite(hex: string): { valid: boolean; ratio: number } {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return { valid: false, ratio: 1 };
  const n = parseInt(m[1] ?? '0', 16);
  const [c0 = 0, c1 = 0, c2 = 0] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * c0 + 0.7152 * c1 + 0.0722 * c2;
  const ratio = (1 + 0.05) / (lum + 0.05);
  return { valid: ratio >= 3.0, ratio: Number(ratio.toFixed(2)) };
}

export function validateLogoFile(
  mimeType: string,
  buf: Buffer,
): { valid: boolean; width?: number; height?: number; reason?: string } {
  if (buf.length > 2 * 1024 * 1024) {
    return { valid: false, reason: 'Logo exceeds 2 MB limit' };
  }
  if (mimeType === 'image/png') {
    const sig = buf.subarray(0, 8);
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (!sig.equals(pngSig) || buf.length < 24) {
      return { valid: false, reason: 'Invalid PNG signature' };
    }
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width < 128 || height < 128) {
      return { valid: false, width, height, reason: 'PNG logo must be at least 128x128 pixels' };
    }
    return { valid: true, width, height };
  }
  if (mimeType === 'image/svg+xml') {
    const text = buf.toString('utf8');
    if (!text.includes('<svg')) {
      return { valid: false, reason: 'Invalid SVG file' };
    }
    if (/<script/i.test(text)) {
      return { valid: false, reason: 'SVG must not contain scripts' };
    }
    return { valid: true, width: 128, height: 128 };
  }
  return { valid: false, reason: 'Only PNG (>=128px) or SVG logos are supported' };
}
