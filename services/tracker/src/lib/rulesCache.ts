import type { FraudRuleConfig } from '@brand-analytics/fraud';
import { pgPool, redis } from './clients.js';

class SimpleLru {
  private map = new Map<string, { val: string; exp: number }>();
  constructor(private readonly max = 5000, private readonly ttlMs = 30_000) {}
  get(key: string): string | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.exp) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.val;
  }
  set(key: string, val: string) {
    if (this.map.size >= this.max) {
      const firstKey = this.map.keys().next().value;
      if (firstKey !== undefined) this.map.delete(firstKey);
    }
    this.map.set(key, { val, exp: Date.now() + this.ttlMs });
  }
  clear() {
    this.map.clear();
  }
}

export interface CachedOffer {
  id: string;
  accountId: string;
  publicId: string;
  status: string;
  networkId: string | null;
  domainId: string | null;
  countries: string[];
  states: string[];
  devices: string[];
  defaultUrl: string;
  deviceUrls: Record<string, string | undefined>;
  overridePerDevice: boolean;
  landingPages: Array<{ url: string; weight: number }>;
  revenueMinor: number;
  payoutMinor: number;
  perCountryPayouts: Array<{ country: string; revenueMinor: number; payoutMinor: number }>;
  currency: string;
  timezone: string;
  days: string[];
  expiresAt: string | null;
  filters: {
    proxyCheck?: boolean;
    httpsOnly?: boolean;
    allowSnapchatBrowser?: boolean;
    uniqueClick?: boolean;
  };
  referrer: 'direct' | 'facebook' | 'google' | 'youtube';
  referralParams: { utmSource?: string; utmMedium?: string; utmCampaign?: string };
  caps: { daily: number; weekly: number; monthly: number; total: number };
  fallbackUrl: string;
  accessMode: 'open' | 'approval_required';
  clickMacro: string;
  allowDuplicateConversions: boolean;
  holdDays: number;
}

export interface CachedPublisher {
  id: string;
  accountId: string;
  publicId: string;
  status: string;
  defaultPostbackUrl: string;
}

export interface CachedAccount {
  id: string;
  status: string;
  defaultHoldDays: number;
  monthlyClickQuota: number | null;
  quotaBehavior: 'warn' | 'stop';
  referrerExclusions: string[];
  fraudRules: FraudRuleConfig[];
}

const lru = new SimpleLru(5000, 30_000);
const REDIS_TTL_SEC = 300;

async function getOrLoad<T>(key: string, loader: () => Promise<T | null>): Promise<T | null> {
  const mem = lru.get(key);
  if (mem) return JSON.parse(mem) as T;

  try {
    const cached = await redis.get(key);
    if (cached) {
      lru.set(key, cached);
      return JSON.parse(cached) as T;
    }
  } catch {
    // fall through to DB on Redis miss/error
  }

  const loaded = await loader();
  if (!loaded) return null;

  const serialized = JSON.stringify(loaded);
  lru.set(key, serialized);
  await redis.set(key, serialized, 'EX', REDIS_TTL_SEC).catch(() => undefined);
  return loaded;
}

export async function getOfferByPublicId(publicId: string): Promise<CachedOffer | null> {
  return getOrLoad(`rules:offer:${publicId}`, async () => {
    const res = await pgPool.query(
      `select o.*, n.allow_duplicate_conversions, n.hold_days, pt.macro_map
       from public.offers o
       left join public.networks n on n.id = o.network_id
       left join public.postback_templates pt on pt.id = n.postback_template_id
       where o.public_id = $1
       limit 1`,
      [publicId],
    );
    const r = res.rows[0];
    if (!r) return null;
    const macroMap = (r.macro_map ?? {}) as Record<string, string>;
    return {
      id: r.id,
      accountId: r.account_id,
      publicId: r.public_id,
      status: r.status,
      networkId: r.network_id,
      domainId: r.domain_id,
      countries: r.countries ?? [],
      states: r.states ?? [],
      devices: r.devices ?? ['pc', 'android', 'ios', 'tablet'],
      defaultUrl: r.default_url,
      deviceUrls: r.device_urls ?? {},
      overridePerDevice: Boolean(r.override_per_device),
      landingPages: r.landing_pages ?? [],
      revenueMinor: r.revenue_minor ?? 0,
      payoutMinor: r.payout_minor ?? 0,
      perCountryPayouts: r.per_country_payouts ?? [],
      currency: r.currency ?? 'USD',
      timezone: r.timezone ?? 'America/New_York',
      days: r.days ?? ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
      expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      filters: r.filters ?? {},
      referrer: r.referrer ?? 'direct',
      referralParams: r.referral_params ?? {},
      caps: r.caps ?? { daily: 0, weekly: 0, monthly: 0, total: 0 },
      fallbackUrl: r.fallback_url ?? '',
      accessMode: r.access_mode ?? 'open',
      clickMacro: macroMap.click_id ?? '{aff_click_id}',
      allowDuplicateConversions: Boolean(r.allow_duplicate_conversions),
      holdDays: Number(r.hold_days ?? 14),
    };
  });
}

export async function getPublisherByPublicId(publicId: string): Promise<CachedPublisher | null> {
  return getOrLoad(`rules:publisher:${publicId}`, async () => {
    const res = await pgPool.query(
      `select id, account_id, public_id, status, default_postback_url
       from public.publishers
       where public_id = $1
       limit 1`,
      [publicId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      accountId: r.account_id,
      publicId: r.public_id,
      status: r.status,
      defaultPostbackUrl: r.default_postback_url ?? '',
    };
  });
}

export async function getAccountRules(accountId: string): Promise<CachedAccount | null> {
  return getOrLoad(`rules:account:${accountId}`, async () => {
    const [acctRes, exclRes, fraudRes] = await Promise.all([
      pgPool.query(
        `select a.id, a.status, a.default_hold_days, p.monthly_click_quota, p.quota_behavior
         from public.accounts a
         left join public.plans p on p.id = a.plan_id
         where a.id = $1 limit 1`,
        [accountId],
      ),
      pgPool.query(`select publisher_id from public.referrer_exclusions where account_id = $1`, [
        accountId,
      ]),
      pgPool.query(
        `select rule_type, enabled, weight, action, config from public.fraud_rules where account_id = $1`,
        [accountId],
      ),
    ]);
    const a = acctRes.rows[0];
    if (!a) return null;
    return {
      id: a.id,
      status: a.status,
      defaultHoldDays: Number(a.default_hold_days ?? 14),
      monthlyClickQuota: a.monthly_click_quota != null ? Number(a.monthly_click_quota) : null,
      quotaBehavior: a.quota_behavior === 'stop' ? 'stop' : 'warn',
      referrerExclusions: exclRes.rows.map((row) => row.publisher_id),
      fraudRules: fraudRes.rows.map((row) => ({
        ruleType: row.rule_type,
        enabled: row.enabled,
        weight: Number(row.weight),
        action: row.action,
        floodLimitPerMin: row.config?.floodLimitPerMin,
      })),
    };
  });
}

export async function isPublisherAssigned(
  offerId: string,
  publisherId: string,
): Promise<{ assigned: boolean; payoutOverrideMinor: number | null }> {
  const cached = await getOrLoad(`rules:assign:${offerId}:${publisherId}`, async () => {
    const res = await pgPool.query(
      `select status, payout_override_minor from public.offer_assignments
       where offer_id = $1 and publisher_id = $2 limit 1`,
      [offerId, publisherId],
    );
    const row = res.rows[0];
    if (!row || row.status !== 'approved') {
      return { assigned: false, payoutOverrideMinor: null };
    }
    return {
      assigned: true,
      payoutOverrideMinor: row.payout_override_minor ?? null,
    };
  });
  return cached ?? { assigned: false, payoutOverrideMinor: null };
}

export function clearLocalRulesCache() {
  lru.clear();
}
