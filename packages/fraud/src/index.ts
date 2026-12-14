export interface IpIntelResult {
  isProxy: boolean;
  isDatacenter: boolean;
  country?: string;
}

export interface IpIntel {
  lookup(ip: string): Promise<IpIntelResult>;
}

function ipToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function matchesCidr(ip: string, cidr: string): boolean {
  const [net, bitsStr] = cidr.split('/');
  if (!net || !bitsStr) return ip === cidr;
  const ipInt = ipToInt(ip);
  const netInt = ipToInt(net);
  const bits = Number(bitsStr);
  if (ipInt === null || netInt === null || Number.isNaN(bits)) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

/**
 * Pluggable stub IpIntel using configurable CIDR lists.
 * Used as a fallback when no external IP_INTEL_API_URL is configured.
 */
export class CidrIpIntel implements IpIntel {
  constructor(
    private readonly proxyCidrs: string[] = ['198.51.100.0/24'],
    private readonly datacenterCidrs: string[] = ['203.0.113.0/24'],
  ) {}

  async lookup(ip: string): Promise<IpIntelResult> {
    const clean = ip.replace(/^::ffff:/, '');
    return {
      isProxy: this.proxyCidrs.some((c) => matchesCidr(clean, c)),
      isDatacenter: this.datacenterCidrs.some((c) => matchesCidr(clean, c)),
    };
  }
}

export interface HttpIpIntelOptions {
  apiUrl: string;
  apiKey?: string;
  timeoutMs?: number;
  fallback?: IpIntel;
}

/**
 * Production HTTP IP-intelligence provider (e.g. IPQualityScore / Spur / custom proxy).
 * Falls back gracefully to CidrIpIntel on timeout or network error.
 */
export class HttpIpIntel implements IpIntel {
  private readonly fallback: IpIntel;
  private readonly timeoutMs: number;

  constructor(private readonly opts: HttpIpIntelOptions) {
    this.fallback = opts.fallback ?? new CidrIpIntel();
    this.timeoutMs = opts.timeoutMs ?? 800;
  }

  async lookup(ip: string): Promise<IpIntelResult> {
    const clean = ip.replace(/^::ffff:/, '');
    try {
      const url = this.opts.apiUrl.replace('{ip}', encodeURIComponent(clean));
      const headers: Record<string, string> = {};
      if (this.opts.apiKey) headers['Authorization'] = `Bearer ${this.opts.apiKey}`;
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return this.fallback.lookup(clean);
      const data = (await res.json()) as {
        proxy?: boolean;
        vpn?: boolean;
        tor?: boolean;
        datacenter?: boolean;
        hosting?: boolean;
        country_code?: string;
      };
      return {
        isProxy: Boolean(data.proxy || data.vpn || data.tor),
        isDatacenter: Boolean(data.datacenter || data.hosting),
        country: data.country_code,
      };
    } catch {
      return this.fallback.lookup(clean);
    }
  }
}

export type FraudRuleType =
  | 'proxy'
  | 'datacenter_ip'
  | 'bot_ua'
  | 'click_flood'
  | 'geo_mismatch'
  | 'duplicate_ip'
  | 'short_ctit';

export type FraudAction = 'flag' | 'hold' | 'block';

export interface FraudRuleConfig {
  ruleType: FraudRuleType;
  enabled: boolean;
  weight: number;
  action: FraudAction;
  floodLimitPerMin?: number;
}

export const DEFAULT_FRAUD_RULES: FraudRuleConfig[] = [
  { ruleType: 'proxy', enabled: true, weight: 0.45, action: 'hold' },
  { ruleType: 'datacenter_ip', enabled: true, weight: 0.35, action: 'flag' },
  { ruleType: 'bot_ua', enabled: true, weight: 0.6, action: 'block' },
  { ruleType: 'click_flood', enabled: true, weight: 0.5, action: 'block', floodLimitPerMin: 60 },
  { ruleType: 'geo_mismatch', enabled: true, weight: 0.25, action: 'flag' },
  { ruleType: 'duplicate_ip', enabled: true, weight: 0.2, action: 'flag' },
  { ruleType: 'short_ctit', enabled: true, weight: 0.4, action: 'hold' },
];

export interface ClickFraudInput {
  ip: string;
  userAgent: string;
  country: string;
  offerCountries: string[];
  proxyCheckEnabled: boolean;
  ipClicksPerMinute: number;
  isDuplicateIp: boolean;
  allowlistIps?: string[];
  blocklistIps?: string[];
}

export interface ClickFraudEvaluation {
  score: number;
  reasons: string[];
  decision: 'allow' | 'flag' | 'hold' | 'block';
}

const BOT_UA_REGEX = /(bot|crawler|spider|headless|scrapy|python-requests|curl\/|wget\/)/i;

export async function evaluateClickFraud(
  input: ClickFraudInput,
  rules: FraudRuleConfig[] = DEFAULT_FRAUD_RULES,
  ipIntel: IpIntel = new CidrIpIntel(),
): Promise<ClickFraudEvaluation> {
  const cleanIp = input.ip.replace(/^::ffff:/, '');
  if (input.allowlistIps?.includes(cleanIp)) {
    return { score: 0, reasons: [], decision: 'allow' };
  }
  if (input.blocklistIps?.includes(cleanIp)) {
    return { score: 1, reasons: ['blocklist_ip'], decision: 'block' };
  }

  const ruleMap = new Map(rules.map((r) => [r.ruleType, r]));
  const intel = input.proxyCheckEnabled
    ? await ipIntel.lookup(cleanIp)
    : { isProxy: false, isDatacenter: false };

  let score = 0;
  const reasons: string[] = [];
  let decision: ClickFraudEvaluation['decision'] = 'allow';

  const elevate = (action: FraudAction) => {
    const rank = { allow: 0, flag: 1, hold: 2, block: 3 };
    if (rank[action] > rank[decision]) decision = action;
  };

  const applyRule = (type: FraudRuleType, triggered: boolean, reason: string) => {
    if (!triggered) return;
    const rule = ruleMap.get(type);
    if (!rule || !rule.enabled) return;
    score += rule.weight;
    reasons.push(reason);
    elevate(rule.action);
  };

  applyRule('proxy', input.proxyCheckEnabled && intel.isProxy, 'proxy_ip');
  applyRule('datacenter_ip', input.proxyCheckEnabled && intel.isDatacenter, 'datacenter_ip');
  applyRule('bot_ua', BOT_UA_REGEX.test(input.userAgent), 'bot_ua');

  const floodRule = ruleMap.get('click_flood');
  const floodLimit = floodRule?.floodLimitPerMin ?? 60;
  applyRule('click_flood', input.ipClicksPerMinute > floodLimit, 'click_flood');

  const geoMismatch =
    input.offerCountries.length > 0 &&
    input.country !== 'XX' &&
    !input.offerCountries.includes(input.country);
  applyRule('geo_mismatch', geoMismatch, 'geo_mismatch');

  applyRule('duplicate_ip', input.isDuplicateIp, 'duplicate_ip');

  return {
    score: Math.min(1, Math.round(score * 100) / 100),
    reasons,
    decision,
  };
}

export function evaluateConversionFraud(input: {
  ctitSeconds: number;
  clickFraudScore: number;
  clickFraudReasons: string[];
}): { score: number; reasons: string[]; holdForReview: boolean } {
  const reasons = [...input.clickFraudReasons];
  let score = input.clickFraudScore;

  if (input.ctitSeconds >= 0 && input.ctitSeconds < 15) {
    reasons.push('short_ctit');
    score = Math.min(1, Math.round((score + 0.4) * 100) / 100);
  }

  return {
    score,
    reasons,
    holdForReview: score >= 0.4 || reasons.includes('short_ctit'),
  };
}
