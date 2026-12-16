import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import {
  CidrIpIntel,
  DEFAULT_FRAUD_RULES,
  HttpIpIntel,
  evaluateClickFraud,
} from '@brand-analytics/fraud';
import { pgPool, redis } from '../lib/clients.js';
import { getOfferTimeParts, parseDevice } from '../lib/geoUa.js';
import {
  getAccountRules,
  getOfferByPublicId,
  getPublisherByPublicId,
  isPublisherAssigned,
} from '../lib/rulesCache.js';

const ipIntel = process.env.IP_INTEL_API_URL
  ? new HttpIpIntel({
      apiUrl: process.env.IP_INTEL_API_URL,
      apiKey: process.env.IP_INTEL_API_KEY,
    })
  : new CidrIpIntel();
const CLICK_CONTEXT_TTL_SEC = 30 * 24 * 60 * 60; // 30 days

function neutralPage(title: string, message: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:system-ui;padding:48px;text-align:center;color:#334155"><h2>${title}</h2><p>${message}</p></body></html>`;
}

function chooseDestination(
  offer: Awaited<ReturnType<typeof getOfferByPublicId>> & object,
  device: 'pc' | 'android' | 'ios' | 'tablet',
): string {
  if (offer.overridePerDevice && offer.deviceUrls[device]) {
    return offer.deviceUrls[device]!;
  }
  if (offer.landingPages.length > 0) {
    const totalWeight = offer.landingPages.reduce((sum, lp) => sum + lp.weight, 0);
    let roll = Math.random() * totalWeight;
    for (const lp of offer.landingPages) {
      roll -= lp.weight;
      if (roll <= 0) return lp.url;
    }
  }
  return offer.defaultUrl;
}

function appendClickId(url: string, macro: string, clickId: string): string {
  if (url.includes(macro)) {
    return url.replaceAll(macro, encodeURIComponent(clickId));
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}click_id=${encodeURIComponent(clickId)}`;
}

function appendReferralParams(
  url: string,
  referrer: string,
  params?: { utmSource?: string; utmMedium?: string; utmCampaign?: string },
): string {
  if (referrer === 'direct' || !params) return url;
  const pairs: Array<[string, string]> = [];
  if (params.utmSource?.trim()) pairs.push(['utm_source', params.utmSource.trim()]);
  if (params.utmMedium?.trim()) pairs.push(['utm_medium', params.utmMedium.trim()]);
  if (params.utmCampaign?.trim()) pairs.push(['utm_campaign', params.utmCampaign.trim()]);
  if (pairs.length === 0) return url;
  const parsed = new URL(url);
  for (const [k, v] of pairs) {
    parsed.searchParams.set(k, v);
  }
  return parsed.toString();
}

function renderReferrerBounce(referrer: string, destinationUrl: string): string {
  const refDomain =
    referrer === 'facebook'
      ? 'https://l.facebook.com'
      : referrer === 'google'
        ? 'https://www.google.com'
        : 'https://www.youtube.com';
  const safeAttrUrl = destinationUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="origin"><meta http-equiv="refresh" content="0;url=${safeAttrUrl}"><title>Redirecting</title></head><body data-referrer-hop="${refDomain}"><script>window.location.replace(${JSON.stringify(destinationUrl)});</script></body></html>`;
}

export async function clickRoutes(app: FastifyInstance) {
  app.get('/go-go', async (req, reply) => {
    const q = req.query as {
      o?: string;
      p?: string;
      sp?: string;
      sub1?: string;
      sub2?: string;
      sub3?: string;
      sub4?: string;
      sub5?: string;
    };

    if (!q.o || !q.p) {
      return reply.code(404).type('text/html').send(neutralPage('Link unavailable', 'Missing tracking parameters.'));
    }

    const [offer, publisher] = await Promise.all([
      getOfferByPublicId(q.o),
      getPublisherByPublicId(q.p),
    ]);

    if (!offer || !publisher || offer.accountId !== publisher.accountId) {
      return reply.code(404).type('text/html').send(neutralPage('Offer unavailable', 'This link is no longer active.'));
    }

    const [account, liveStatus] = await Promise.all([
      getAccountRules(offer.accountId),
      redis.get(`account:status:${offer.accountId}`).catch(() => null),
    ]);
    const effectiveAccountStatus = liveStatus ?? account?.status;
    if (!account || effectiveAccountStatus === 'suspended' || publisher.status !== 'active' || offer.status !== 'active') {
      return reply.code(404).type('text/html').send(neutralPage('Offer unavailable', 'This campaign is currently paused.'));
    }

    // Monthly plan click quota enforcement
    const now = new Date();
    if (account.monthlyClickQuota && account.monthlyClickQuota > 0) {
      const yyyymm = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      const quotaKey = `quota:clicks:${offer.accountId}:${yyyymm}`;
      const currentMonthly = await redis.incr(quotaKey).catch(() => 0);
      if (currentMonthly === 1) {
        await redis.expire(quotaKey, 35 * 24 * 60 * 60).catch(() => undefined);
      }
      if (currentMonthly > account.monthlyClickQuota && account.quotaBehavior === 'stop') {
        return reply
          .code(403)
          .type('text/html')
          .send(neutralPage('Campaign paused', 'Monthly click quota reached for this workspace.'));
      }
    }

    // Expiry check
    if (offer.expiresAt && new Date(offer.expiresAt).getTime() <= now.getTime()) {
      return reply.code(410).type('text/html').send(neutralPage('Offer expired', 'This campaign has ended.'));
    }

    // Weekday schedule in offer's own timezone
    const timeParts = getOfferTimeParts(now, offer.timezone || 'America/New_York');
    if (offer.days.length > 0 && !offer.days.includes(timeParts.weekday)) {
      return reply.code(403).type('text/html').send(neutralPage('Offer paused', 'Offer is outside scheduled days.'));
    }

    // Assignment check
    const assignment = await isPublisherAssigned(offer.id, publisher.id);
    if (offer.accessMode === 'approval_required' && !assignment.assigned) {
      return reply.code(403).type('text/html').send(neutralPage('Access denied', 'Publisher is not approved for this offer.'));
    }

    // HTTPS / Snapchat rules
    const ua = String(req.headers['user-agent'] ?? '');
    if (offer.filters.httpsOnly && req.protocol !== 'https' && req.headers['x-forwarded-proto'] !== 'https') {
      return reply.code(403).type('text/html').send(neutralPage('HTTPS required', 'Secure connection required.'));
    }
    if (!offer.filters.allowSnapchatBrowser && /Snapchat/i.test(ua)) {
      return reply.code(403).type('text/html').send(neutralPage('Browser unsupported', 'Please open in your default browser.'));
    }

    // Device & geo targeting
    const { device, os, browser } = parseDevice(ua);
    if (offer.devices.length > 0 && !offer.devices.includes(device)) {
      if (offer.fallbackUrl) return reply.redirect(offer.fallbackUrl, 302);
      return reply.code(403).type('text/html').send(neutralPage('Device not eligible', 'This offer does not accept your device.'));
    }

    const country = String(req.headers['cf-ipcountry'] ?? req.headers['x-geo-country'] ?? 'US').toUpperCase();
    const state = String(req.headers['x-geo-state'] ?? '');
    if (offer.countries.length > 0 && !offer.countries.includes(country)) {
      if (offer.fallbackUrl) return reply.redirect(offer.fallbackUrl, 302);
      return reply.code(403).type('text/html').send(neutralPage('Region unavailable', 'Offer not available in your country.'));
    }

    // Redis atomic caps
    const capKeys = [
      { key: `cap:offer:${offer.id}:d:${timeParts.dayKey}`, limit: offer.caps.daily, ttl: 172800 },
      { key: `cap:offer:${offer.id}:w:${timeParts.weekKey}`, limit: offer.caps.weekly, ttl: 864000 },
      { key: `cap:offer:${offer.id}:m:${timeParts.monthKey}`, limit: offer.caps.monthly, ttl: 2851200 },
      { key: `cap:offer:${offer.id}:total`, limit: offer.caps.total, ttl: 0 },
    ];
    for (const c of capKeys) {
      if (c.limit > 0) {
        const current = await redis.incr(c.key);
        if (current === 1 && c.ttl > 0) await redis.expire(c.key, c.ttl);
        if (current > c.limit) {
          if (offer.fallbackUrl) return reply.redirect(offer.fallbackUrl, 302);
          return reply.code(429).type('text/html').send(neutralPage('Cap reached', 'Daily or total cap reached.'));
        }
      }
    }

    // Fraud & flood check
    const ip = String(req.headers['x-forwarded-for'] ?? req.ip ?? '127.0.0.1').split(',')[0]!.trim();
    const minuteBucket = Math.floor(now.getTime() / 60000);
    const floodKey = `ip:flood:${offer.accountId}:${ip}:${minuteBucket}`;
    const ipUaHash = crypto.createHash('sha1').update(`${ip}|${ua}|${offer.id}`).digest('hex');
    const uniqKey = `uniq:${offer.id}:${ipUaHash}`;

    const [ipClicksPerMin, uniqSet] = await Promise.all([
      redis.incr(floodKey).then(async (n) => {
        if (n === 1) await redis.expire(floodKey, 120);
        return n;
      }),
      redis.set(uniqKey, '1', 'EX', 86400, 'NX'),
    ]);
    const isDuplicateIp = uniqSet === null;

    const fraud = await evaluateClickFraud(
      {
        ip,
        userAgent: ua,
        country,
        offerCountries: offer.countries,
        proxyCheckEnabled: offer.filters.proxyCheck !== false,
        ipClicksPerMinute: ipClicksPerMin,
        isDuplicateIp,
      },
      account.fraudRules.length > 0 ? account.fraudRules : DEFAULT_FRAUD_RULES,
      ipIntel,
    );

    const clickId = `clk_${nanoid(16)}`;
    const rawDest = chooseDestination(offer, device);
    const finalDest = appendReferralParams(
      appendClickId(rawDest, offer.clickMacro, clickId),
      offer.referrer,
      offer.referralParams,
    );
    const status = fraud.decision === 'block' ? 'blocked' : 'valid';

    const eventPayload = {
      accountId: offer.accountId,
      clickId,
      offerId: offer.id,
      offerPublicId: offer.publicId,
      publisherId: publisher.id,
      publisherPublicId: publisher.publicId,
      subPublisherId: q.sp ?? '',
      networkId: offer.networkId ?? '',
      domainId: offer.domainId ?? '',
      at: now.toISOString(),
      ip,
      country,
      state,
      device,
      os,
      browser,
      referrer: String(req.headers.referer ?? ''),
      sub1: q.sub1 ?? '',
      sub2: q.sub2 ?? '',
      sub3: q.sub3 ?? '',
      sub4: q.sub4 ?? '',
      sub5: q.sub5 ?? '',
      fraudScore: fraud.score,
      fraudReasons: fraud.reasons,
      status,
      destinationHost: new URL(finalDest).host,
    };

    const clickContext = {
      ...eventPayload,
      revenueMinor: offer.revenueMinor,
      payoutMinor: assignment.payoutOverrideMinor ?? offer.payoutMinor,
      perCountryPayouts: offer.perCountryPayouts,
      currency: offer.currency,
      allowDuplicateConversions: offer.allowDuplicateConversions,
      holdDays: offer.holdDays || account.defaultHoldDays,
      defaultPostbackUrl: publisher.defaultPostbackUrl,
    };

    // Single Redis pipeline: store click context (30d) + XADD to events:click
    await redis
      .pipeline()
      .set(`click:${clickId}`, JSON.stringify(clickContext), 'EX', CLICK_CONTEXT_TTL_SEC)
      .xadd('events:click', '*', 'payload', JSON.stringify(eventPayload))
      .exec();

    // Persist click directly to Supabase Postgres when ClickHouse is not configured
    if (!process.env.CLICKHOUSE_URL) {
      await pgPool
        .query(
          `insert into public.click_events (
             account_id, click_id, offer_id, publisher_id, sub_publisher_id, network_id, domain_id,
             at, ip, country, state, device, os, browser, referrer,
             sub1, sub2, sub3, sub4, sub5, fraud_score, fraud_reasons, status, destination_host
           ) values (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12, $13, $14, $15,
             $16, $17, $18, $19, $20, $21, $22, $23, $24
           ) on conflict (account_id, click_id) do nothing`,
          [
            eventPayload.accountId,
            eventPayload.clickId,
            eventPayload.offerId,
            eventPayload.publisherId,
            eventPayload.subPublisherId,
            eventPayload.networkId,
            eventPayload.domainId,
            eventPayload.at,
            eventPayload.ip,
            eventPayload.country,
            eventPayload.state,
            eventPayload.device,
            eventPayload.os,
            eventPayload.browser,
            eventPayload.referrer,
            eventPayload.sub1,
            eventPayload.sub2,
            eventPayload.sub3,
            eventPayload.sub4,
            eventPayload.sub5,
            eventPayload.fraudScore,
            eventPayload.fraudReasons,
            eventPayload.status,
            eventPayload.destinationHost,
          ],
        )
        .catch(() => undefined);
    }

    if (status === 'blocked') {
      return reply.code(403).type('text/html').send(neutralPage('Traffic blocked', 'Request blocked by traffic filters.'));
    }

    // Referrer rule: intermediate bounce page unless publisher is on exclusion list
    if (offer.referrer !== 'direct' && !account.referrerExclusions.includes(publisher.id)) {
      return reply.code(200).type('text/html').send(renderReferrerBounce(offer.referrer, finalDest));
    }

    return reply.redirect(finalDest, 302);
  });
}
