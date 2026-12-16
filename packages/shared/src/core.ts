import { z } from 'zod';

export const PAYOUT_TYPES = ['CPA', 'CPL', 'RevShare'] as const;
export const NETWORK_STATUSES = ['active', 'paused'] as const;
export const DOMAIN_STATUSES = ['active', 'pending_dns', 'failing', 'disabled'] as const;
export const SSL_STATUSES = ['valid', 'awaiting', 'renewal_failed'] as const;
export const OFFER_STATUSES = ['active', 'paused', 'expired', 'capped', 'archived', 'draft'] as const;
export const OFFER_DEVICES = ['pc', 'android', 'ios', 'tablet'] as const;
export const OFFER_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const OFFER_REFERRERS = ['direct', 'facebook', 'google', 'youtube'] as const;

export const networkInputSchema = z.object({
  name: z.string().min(2).max(120),
  softwareType: z.string().min(1).max(60).default('Custom'),
  customTrackingParam: z.string().max(64).optional().or(z.literal('')),
  customPostbackUrl: z.string().max(500).optional().or(z.literal('')),
  allowDuplicateConversions: z.boolean().default(false),
  payoutType: z.enum(PAYOUT_TYPES).default('CPA'),
  defaultCurrency: z.string().length(3).default('USD'),
  holdDays: z.number().int().min(0).max(180).default(14),
  status: z.enum(NETWORK_STATUSES).default('active'),
});

export const domainInputSchema = z.object({
  name: z
    .string()
    .min(3)
    .max(253)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Enter a valid domain name'),
  sslStatus: z.enum(SSL_STATUSES).optional(),
});

export const perCountryPayoutSchema = z.object({
  country: z.string().length(2),
  revenueMinor: z.number().int().min(0),
  payoutMinor: z.number().int().min(0),
});

export const landingPageSchema = z.object({
  url: z.string().url(),
  weight: z.number().int().min(1).max(100),
});

export const offerInputSchema = z.object({
  name: z.string().min(2).max(160),
  status: z.enum(OFFER_STATUSES).default('active'),
  networkId: z.string().uuid().nullable().optional(),
  domainId: z.string().uuid().nullable().optional(),
  tags: z.array(z.string()).default([]),
  vertical: z.string().min(1).max(60).default('Insurance'),
  countries: z.array(z.string().length(2)).default(['US']),
  states: z.array(z.string()).default([]),
  devices: z.array(z.enum(OFFER_DEVICES)).default(['pc', 'android', 'ios', 'tablet']),
  os: z.array(z.string()).default([]),
  browsers: z.array(z.string()).default([]),
  defaultUrl: z.string().url('Default destination URL must be a valid URL'),
  deviceUrls: z
    .object({
      pc: z.string().url().optional().or(z.literal('')),
      android: z.string().url().optional().or(z.literal('')),
      ios: z.string().url().optional().or(z.literal('')),
      tablet: z.string().url().optional().or(z.literal('')),
    })
    .default({}),
  overridePerDevice: z.boolean().default(false),
  landingPages: z.array(landingPageSchema).default([]),
  revenueMinor: z.number().int().min(0).default(0),
  payoutMinor: z.number().int().min(0).default(0),
  perCountryPayouts: z.array(perCountryPayoutSchema).default([]),
  currency: z.string().length(3).default('USD'),
  timezone: z.string().min(1).default('America/New_York'),
  days: z.array(z.enum(OFFER_DAYS)).default(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  expiresAt: z.string().nullable().optional(),
  filters: z
    .object({
      proxyCheck: z.boolean().default(true),
      httpsOnly: z.boolean().default(false),
      allowSnapchatBrowser: z.boolean().default(false),
      uniqueClick: z.boolean().default(false),
    })
    .default({
      proxyCheck: true,
      httpsOnly: false,
      allowSnapchatBrowser: false,
      uniqueClick: false,
    }),
  referrer: z.enum(OFFER_REFERRERS).default('direct'),
  referralParams: z
    .object({
      utmSource: z.string().max(120).optional().or(z.literal('')),
      utmMedium: z.string().max(120).optional().or(z.literal('')),
      utmCampaign: z.string().max(120).optional().or(z.literal('')),
    })
    .default({}),
  caps: z
    .object({
      daily: z.number().int().min(0).default(0),
      weekly: z.number().int().min(0).default(0),
      monthly: z.number().int().min(0).default(0),
      total: z.number().int().min(0).default(0),
    })
    .default({ daily: 0, weekly: 0, monthly: 0, total: 0 }),
  fallbackUrl: z.string().url().optional().or(z.literal('')),
  accessMode: z.enum(['open', 'approval_required']).default('open'),
  description: z.string().max(2000).default(''),
  publisherIds: z.array(z.string().uuid()).optional(),
});

export const offerBulkSchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
  action: z.enum(['enable', 'pause', 'archive', 'delete']),
});

export type NetworkInput = z.infer<typeof networkInputSchema>;
export type DomainInput = z.infer<typeof domainInputSchema>;
export type OfferInput = z.infer<typeof offerInputSchema>;
