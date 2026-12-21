import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { pgPool, redis } from './clients.js';
import { env } from './env.js';

export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'platform',
  'mail',
  'cdn',
  'track',
  'assets',
  'ba-assets',
  'static',
  'support',
  'billing',
  'send',
  'rsend',
  'smtp',
  'imap',
  'pop',
  'ftp',
]);

export const SUBDOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])?$/;

export interface ResolvedTenant {
  id: string;
  displayCode: string;
  name: string;
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  subdomain: string;
  subdomainEnabled: boolean;
  status: 'trial' | 'active' | 'suspended';
  deletedAt: string | null;
}

export interface RequestTenantContext {
  mode: 'main' | 'tenant';
  host: string;
  rootDomain: string;
  origin: string;
  subdomain: string | null;
  tenant: ResolvedTenant | null;
}

export function slugifySubdomain(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function validateSubdomainSlug(raw: string): { valid: boolean; normalized: string; reason?: string } {
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized.length < 3) {
    return { valid: false, normalized, reason: 'Subdomain must be at least 3 characters' };
  }
  if (!SUBDOMAIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Use 3-48 lowercase letters, numbers, or hyphens (no dots or leading/trailing hyphen)',
    };
  }
  if (RESERVED_SUBDOMAINS.has(normalized)) {
    return { valid: false, normalized, reason: 'This subdomain is reserved' };
  }
  return { valid: true, normalized };
}

function stripPort(hostHeader: string | undefined): string {
  if (!hostHeader) return '';
  return hostHeader.split(',')[0]!.trim().toLowerCase().replace(/:\d+$/, '');
}

export function extractVerifiedHost(req: FastifyRequest): string {
  const signedHost = stripPort(req.headers['x-tenant-host'] as string | undefined);
  const tsRaw = String(req.headers['x-tenant-ts'] ?? '').trim();
  const sigRaw = String(req.headers['x-tenant-sig'] ?? '').trim();

  if (signedHost && tsRaw && sigRaw && env.proxyHostSecret) {
    const ts = Number(tsRaw);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number.isFinite(ts) && Math.abs(nowSec - ts) <= 300) {
      const expected = crypto
        .createHmac('sha256', env.proxyHostSecret)
        .update(`${tsRaw}:${signedHost}`)
        .digest('hex');
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(sigRaw.toLowerCase(), 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return signedHost;
      }
    }
  }

  return stripPort(req.headers.host);
}

export async function invalidateTenantSubdomainCache(subdomain: string | null | undefined): Promise<void> {
  if (!subdomain) return;
  await redis.del(`tenant:sub:${subdomain.trim().toLowerCase()}`).catch(() => undefined);
}

export async function resolveTenantBySubdomain(subdomain: string): Promise<ResolvedTenant | null> {
  const slug = subdomain.trim().toLowerCase();
  const cacheKey = `tenant:sub:${slug}`;
  try {
    if (redis.status === 'wait') await redis.connect().catch(() => undefined);
    const cached = await redis.get(cacheKey);
    if (cached) {
      return cached === 'null' ? null : (JSON.parse(cached) as ResolvedTenant);
    }
  } catch {
    // ignore cache read failures
  }

  const res = await pgPool.query(
    `select id, display_code, name, brand_name, logo_url, accent_color,
            subdomain, subdomain_enabled, status, deleted_at
     from public.accounts
     where lower(subdomain) = $1
     limit 1`,
    [slug],
  );

  const row = res.rows[0];
  const tenant: ResolvedTenant | null = row
    ? {
        id: row.id,
        displayCode: row.display_code,
        name: row.name,
        brandName: row.brand_name,
        logoUrl: row.logo_url ?? null,
        accentColor: row.accent_color ?? '#4338CA',
        subdomain: row.subdomain,
        subdomainEnabled: Boolean(row.subdomain_enabled),
        status: row.status,
        deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
      }
    : null;

  await redis.set(cacheKey, tenant ? JSON.stringify(tenant) : 'null', 'EX', 60).catch(() => undefined);
  return tenant;
}

export async function resolveTenantFromRequest(req: FastifyRequest): Promise<RequestTenantContext> {
  const rootDomain = env.platformRootDomain;
  const host = extractVerifiedHost(req);
  const proto = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
  const origin = host ? `${proto}://${host}` : env.corsOrigin;

  const suffix = `.${rootDomain}`;
  const isMainHost =
    !host ||
    host === rootDomain ||
    host === `www.${rootDomain}` ||
    host.endsWith('.vercel.app') ||
    host === 'localhost' ||
    host === '127.0.0.1';

  if (isMainHost || !host.endsWith(suffix)) {
    return {
      mode: 'main',
      host,
      rootDomain,
      origin,
      subdomain: null,
      tenant: null,
    };
  }

  const subdomain = host.slice(0, -suffix.length);
  if (!subdomain || subdomain.includes('.') || subdomain === 'www') {
    return {
      mode: 'main',
      host,
      rootDomain,
      origin,
      subdomain: null,
      tenant: null,
    };
  }

  const tenant = await resolveTenantBySubdomain(subdomain);
  return {
    mode: 'tenant',
    host,
    rootDomain,
    origin,
    subdomain,
    tenant,
  };
}
