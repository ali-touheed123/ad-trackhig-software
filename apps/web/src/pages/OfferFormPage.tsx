import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  OFFER_DAYS,
  OFFER_DEVICES,
  OFFER_REFERRERS,
  offerInputSchema,
  type OfferInput,
} from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import {
  Button,
  Card,
  CopyField,
  MultiSelect,
  useToast,
  type SelectOption,
} from '../components/ui';

const COUNTRY_OPTIONS: SelectOption[] = [
  { id: 'US', label: 'United States', meta: 'US' },
  { id: 'CA', label: 'Canada', meta: 'CA' },
  { id: 'GB', label: 'United Kingdom', meta: 'GB' },
  { id: 'AU', label: 'Australia', meta: 'AU' },
  { id: 'PK', label: 'Pakistan', meta: 'PK' },
  { id: 'AE', label: 'United Arab Emirates', meta: 'AE' },
  { id: 'DE', label: 'Germany', meta: 'DE' },
];

const TIMEZONE_OPTIONS: string[] = (() => {
  try {
    const intlWithSupported = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    const vals = intlWithSupported.supportedValuesOf?.('timeZone');
    if (vals?.length) return vals;
  } catch {
    // fallback below
  }
  return ['America/New_York', 'America/Los_Angeles', 'Asia/Karachi', 'Europe/London', 'UTC'];
})();

const DEVICE_LABELS: Record<(typeof OFFER_DEVICES)[number], string> = {
  pc: 'Desktop',
  android: 'Android',
  ios: 'iOS',
  tablet: 'Tablet',
};

export function OfferFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [networks, setNetworks] = useState<Array<{ id: string; name: string }>>([]);
  const [domains, setDomains] = useState<Array<{ id: string; name: string; status?: string }>>([]);
  const [dirty, setDirty] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testClickResult, setTestClickResult] = useState<Record<string, string> | null>(null);
  const [trackingPreview, setTrackingPreview] = useState<string | null>(null);

  const [form, setForm] = useState<OfferInput>({
    name: '',
    status: 'active',
    networkId: null,
    domainId: null,
    tags: [],
    vertical: 'Auto Insurance',
    countries: ['US'],
    states: [],
    devices: ['pc', 'android', 'ios', 'tablet'],
    os: [],
    browsers: [],
    defaultUrl: '',
    deviceUrls: { pc: '', android: '', ios: '', tablet: '' },
    overridePerDevice: false,
    landingPages: [],
    revenueMinor: 0,
    payoutMinor: 0,
    perCountryPayouts: [],
    currency: 'PKR',
    timezone: 'Asia/Karachi',
    days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
    expiresAt: null,
    filters: { proxyCheck: true, httpsOnly: false, allowSnapchatBrowser: false, uniqueClick: false },
    referrer: 'direct',
    referralParams: { utmSource: '', utmMedium: '', utmCampaign: '' },
    caps: { daily: 0, weekly: 0, monthly: 0, total: 0 },
    fallbackUrl: '',
    accessMode: 'open',
    description: '',
    publisherIds: [],
  });

  useEffect(() => {
    Promise.all([
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/networks?pageSize=100'),
      apiRequest<{ data: Array<{ id: string; name: string; status?: string }> }>('/domains?pageSize=100'),
    ]).then(([n, d]) => {
      setNetworks(n.data);
      setDomains(d.data);
    });

    if (id) {
      apiRequest<{ offer: Record<string, unknown>; publisherIds: string[] }>(`/offers/${id}`).then(
        ({ offer, publisherIds }) => {
          setForm({
            name: String(offer.name ?? ''),
            status: (offer.status as OfferInput['status']) ?? 'active',
            networkId: (offer.network_id as string | null) ?? null,
            domainId: (offer.domain_id as string | null) ?? null,
            tags: (offer.tags as string[]) ?? [],
            vertical: String(offer.vertical ?? 'Insurance'),
            countries: (offer.countries as string[]) ?? ['US'],
            states: (offer.states as string[]) ?? [],
            devices: (offer.devices as OfferInput['devices']) ?? ['pc', 'android', 'ios', 'tablet'],
            os: [],
            browsers: [],
            defaultUrl: String(offer.default_url ?? ''),
            deviceUrls: (offer.device_urls as OfferInput['deviceUrls']) ?? {},
            overridePerDevice: Boolean(offer.override_per_device),
            landingPages: [],
            revenueMinor: Number(offer.revenue_minor ?? 0),
            payoutMinor: Number(offer.payout_minor ?? 0),
            perCountryPayouts: (offer.per_country_payouts as OfferInput['perCountryPayouts']) ?? [],
            currency: String(offer.currency ?? 'PKR'),
            timezone: String(offer.timezone ?? 'America/New_York'),
            days: (offer.days as OfferInput['days']) ?? [...OFFER_DAYS],
            expiresAt: (offer.expires_at as string | null) ?? null,
            filters: (offer.filters as OfferInput['filters']) ?? {
              proxyCheck: true,
              httpsOnly: false,
              allowSnapchatBrowser: false,
              uniqueClick: false,
            },
            referrer: (offer.referrer as OfferInput['referrer']) ?? 'direct',
            referralParams: (offer.referral_params as OfferInput['referralParams']) ?? {
              utmSource: '',
              utmMedium: '',
              utmCampaign: '',
            },
            caps: (offer.caps as OfferInput['caps']) ?? { daily: 0, weekly: 0, monthly: 0, total: 0 },
            fallbackUrl: String(offer.fallback_url ?? ''),
            accessMode: (offer.access_mode as OfferInput['accessMode']) ?? 'open',
            description: String(offer.description ?? ''),
            publisherIds,
          });
        },
      );
      apiRequest<{ trackingUrl: string }>(`/offers/${id}/links`).then((l) =>
        setTrackingPreview(l.trackingUrl),
      );
    }
  }, [id]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const updateForm = <K extends keyof OfferInput>(key: K, val: OfferInput[K]) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const saveOffer = async (overrideStatus?: OfferInput['status']) => {
    setFormError(null);
    const candidate = overrideStatus ? { ...form, status: overrideStatus } : form;
    const parsed = offerInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setFormError(parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(' · '));
      return;
    }

    try {
      if (isEdit && id) {
        await apiRequest(`/offers/${id}`, { method: 'PATCH', body: JSON.stringify(parsed.data) });
        showToast({ message: 'Offer updated', tone: 'success' });
      } else {
        const res = await apiRequest<{ offer: { id: string } }>('/offers', {
          method: 'POST',
          body: JSON.stringify(parsed.data),
        });
        showToast({ message: 'Offer created', tone: 'success' });
        navigate(`/app/offers/${res.offer.id}/edit`, { replace: true });
      }
      setDirty(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveOffer();
  };

  const handleTestClick = async () => {
    if (!id) return;
    const res = await apiRequest<{ destinations: Record<string, string> }>(
      `/offers/${id}/test-click`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    setTestClickResult(res.destinations);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-xl pb-20">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">
            {isEdit ? `Edit Offer` : 'Create Offer'}
          </h1>
          <p className="font-body text-body-sm text-surface-variant">
            Configure targeting, device destinations, payouts, and caps.
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          {isEdit && (
            <>
              <Button variant="secondary" onClick={handleTestClick}>
                Test click
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  const res = await apiRequest<{ offer: { id: string } }>(`/offers/${id}/clone`, {
                    method: 'POST',
                    body: JSON.stringify({}),
                  });
                  navigate(`/app/offers/${res.offer.id}/edit`);
                }}
              >
                Clone
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await apiRequest(`/offers/${id}/archive`, { method: 'POST', body: JSON.stringify({}) });
                  navigate('/app/offers');
                }}
              >
                Archive
              </Button>
            </>
          )}
          <Button variant="secondary" onClick={() => void saveOffer('draft')}>
            Save as draft
          </Button>
          <Button type="submit">Save offer</Button>
        </div>
      </div>

      {formError && (
        <div role="alert" className="p-gutter-md rounded-md bg-status-error-bg text-status-error-text font-body text-body-sm">
          {formError}
        </div>
      )}

      {trackingPreview && <CopyField label="Tracking Link Preview" value={trackingPreview} />}

      {testClickResult && (
        <Card title="Test Click Resolution">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm font-mono text-mono-xs">
            {Object.entries(testClickResult).map(([dev, url]) => (
              <div key={dev} className="p-2 rounded-sm bg-surface-low border border-outline-variant truncate">
                <strong>{dev}:</strong> {url}
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl">
        <Card title="Basics">
          <div className="flex flex-col gap-gutter-md">
            <input
              type="text"
              required
              placeholder="Offer name"
              value={form.name}
              onChange={(e) => updateForm('name', e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
            <div className="grid grid-cols-2 gap-gutter-md">
              <select
                value={form.networkId ?? ''}
                onChange={(e) => updateForm('networkId', e.target.value || null)}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                <option value="">Select network…</option>
                {networks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
              <select
                value={form.domainId ?? ''}
                onChange={(e) => updateForm('domainId', e.target.value || null)}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                <option value="">Workspace domain (default — ready now)</option>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                    {d.status && d.status !== 'active' ? ' (Waiting for DNS)' : ''}
                  </option>
                ))}
              </select>
            </div>
            {(() => {
              const selectedDomain = domains.find((d) => d.id === form.domainId);
              if (selectedDomain && selectedDomain.status && selectedDomain.status !== 'active') {
                return (
                  <p className="font-body text-body-xs text-status-warning-text bg-status-warning-bg px-3 py-2 rounded-md">
                    ⚠️ <strong>{selectedDomain.name}</strong> is waiting for DNS verification. Tracking links on this domain won&apos;t record clicks until DNS is pointed, or leave &ldquo;Workspace domain&rdquo; selected to test immediately.
                  </p>
                );
              }
              return null;
            })()}
          </div>
        </Card>

        <Card title="Destinations">
          <div className="flex flex-col gap-gutter-md">
            <input
              type="url"
              required
              placeholder="Default destination URL (https://...)"
              value={form.defaultUrl}
              onChange={(e) => updateForm('defaultUrl', e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
            />
            <label className="inline-flex items-center gap-2 font-label text-label-md">
              <input
                type="checkbox"
                checked={form.overridePerDevice}
                onChange={(e) => updateForm('overridePerDevice', e.target.checked)}
              />
              <span>Override per device</span>
            </label>
            {form.overridePerDevice && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {(['pc', 'android', 'ios', 'tablet'] as const).map((dev) => (
                  <input
                    key={dev}
                    type="url"
                    placeholder={`${dev.toUpperCase()} URL`}
                    value={form.deviceUrls[dev] ?? ''}
                    onChange={(e) =>
                      updateForm('deviceUrls', { ...form.deviceUrls, [dev]: e.target.value })
                    }
                    className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
                  />
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card title="Targeting & Schedule">
          <div className="flex flex-col gap-gutter-md">
            <MultiSelect
              label="Countries"
              value={form.countries}
              onChange={(vals) => updateForm('countries', vals)}
              loadOptions={async (q) =>
                COUNTRY_OPTIONS.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()))
              }
            />

            <div className="flex flex-col gap-1.5">
              <label className="font-label text-label-sm">Devices</label>
              <div className="flex flex-wrap gap-2">
                {OFFER_DEVICES.map((dev) => {
                  const selected = form.devices.includes(dev);
                  return (
                    <button
                      key={dev}
                      type="button"
                      onClick={() => {
                        const next = selected
                          ? form.devices.filter((d) => d !== dev)
                          : [...form.devices, dev];
                        updateForm('devices', next.length ? next : [dev]);
                      }}
                      className={`px-3 py-1 rounded-md border text-label-sm transition-colors ${
                        selected
                          ? 'bg-primary-container text-primary-on-container border-primary'
                          : 'bg-surface text-surface-variant border-outline-variant hover:bg-surface-container'
                      }`}
                    >
                      {DEVICE_LABELS[dev]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-label text-label-sm">Schedule Days</label>
                <div className="flex gap-1.5 text-label-sm">
                  <button
                    type="button"
                    onClick={() => updateForm('days', [...OFFER_DAYS])}
                    className="text-primary hover:underline"
                  >
                    Every day
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => updateForm('days', ['mon', 'tue', 'wed', 'thu', 'fri'])}
                    className="text-primary hover:underline"
                  >
                    Weekdays
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => updateForm('days', ['sat', 'sun'])}
                    className="text-primary hover:underline"
                  >
                    Weekends
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {OFFER_DAYS.map((day) => {
                  const selected = form.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        const next = selected
                          ? form.days.filter((d) => d !== day)
                          : [...form.days, day];
                        updateForm('days', next.length ? next : [day]);
                      }}
                      className={`px-2.5 py-1 rounded-md border text-label-sm capitalize transition-colors ${
                        selected
                          ? 'bg-primary-container text-primary-on-container border-primary'
                          : 'bg-surface text-surface-variant border-outline-variant hover:bg-surface-container'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm">Timezone</label>
                <select
                  value={form.timezone}
                  onChange={(e) => updateForm('timezone', e.target.value)}
                  className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <label className="font-label text-label-sm">Expires</label>
                  <label className="inline-flex items-center gap-1.5 text-label-sm text-surface-variant cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!form.expiresAt}
                      onChange={(e) =>
                        updateForm('expiresAt', e.target.checked ? null : new Date(Date.now() + 30 * 86400_000).toISOString())
                      }
                    />
                    <span>Never expires</span>
                  </label>
                </div>
                {form.expiresAt && (
                  <input
                    type="datetime-local"
                    value={form.expiresAt.slice(0, 16)}
                    onChange={(e) =>
                      updateForm('expiresAt', e.target.value ? new Date(e.target.value).toISOString() : null)
                    }
                    className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-xs"
                  />
                )}
              </div>
            </div>

            <MultiSelect
              label="Assigned Publishers"
              value={form.publisherIds ?? []}
              onChange={(vals) => updateForm('publisherIds', vals)}
              loadOptions={async (q) => {
                const res = await apiRequest<{
                  data: Array<{ id: string; name: string; display_code: string }>;
                }>(`/publishers?q=${encodeURIComponent(q)}&pageSize=25`);
                return res.data.map((p) => ({
                  id: p.id,
                  label: p.name,
                  meta: p.display_code,
                }));
              }}
            />
          </div>
        </Card>

        <Card title="Money, Caps, Click Rules & Referrer">
          <div className="flex flex-col gap-gutter-md">
            <div className="grid grid-cols-2 gap-gutter-md">
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm">Revenue (PKR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={Number((form.revenueMinor / 100).toFixed(2))}
                  onChange={(e) => updateForm('revenueMinor', Math.round(Number(e.target.value || 0) * 100))}
                  className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm">Payout (PKR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={Number((form.payoutMinor / 100).toFixed(2))}
                  onChange={(e) => updateForm('payoutMinor', Math.round(Number(e.target.value || 0) * 100))}
                  className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm pt-1">
              {(
                [
                  ['proxyCheck', 'Proxy check', 'Block clicks above fraud score threshold'],
                  ['httpsOnly', 'HTTPS only', 'Send visitors over HTTPS'],
                  ['allowSnapchatBrowser', 'Allow Snapchat browser', 'Allow Snapchat in-app traffic'],
                  ['uniqueClick', 'Unique clicks', 'Count 1 click per visitor & offer'],
                ] as const
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  className="flex items-start gap-2 rounded-md border border-outline-variant p-2 cursor-pointer hover:bg-surface-low"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={Boolean(form.filters[key])}
                    onChange={(e) =>
                      updateForm('filters', { ...form.filters, [key]: e.target.checked })
                    }
                  />
                  <span className="flex flex-col">
                    <span className="font-label text-label-sm text-surface-on-surface">{title}</span>
                    <span className="font-body text-xs text-surface-variant">{desc}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-gutter-xs">
              {(['daily', 'weekly', 'monthly', 'total'] as const).map((capKey) => (
                <div key={capKey} className="flex flex-col gap-1">
                  <label className="font-label text-label-sm capitalize">{capKey} cap</label>
                  <input
                    type="number"
                    min={0}
                    value={form.caps[capKey]}
                    onChange={(e) =>
                      updateForm('caps', { ...form.caps, [capKey]: Number(e.target.value) })
                    }
                    className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs tabular-nums"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-label text-label-sm">Referrer bounce</label>
              <select
                value={form.referrer}
                onChange={(e) => updateForm('referrer', e.target.value as OfferInput['referrer'])}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                {OFFER_REFERRERS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              {form.referrer !== 'direct' && (
                <div className="flex flex-col gap-2">
                  <p className="font-body text-body-sm text-amber p-2 rounded-sm bg-amber-container">
                    Clicks go to {form.referrer} first. Only publishers on the referral exclusion list
                    reach the offer directly.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="font-label text-label-sm">utm_source</label>
                      <input
                        type="text"
                        value={form.referralParams?.utmSource ?? ''}
                        onChange={(e) =>
                          updateForm('referralParams', {
                            ...(form.referralParams ?? {}),
                            utmSource: e.target.value,
                          })
                        }
                        placeholder={form.referrer}
                        className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="font-label text-label-sm">utm_medium</label>
                      <input
                        type="text"
                        value={form.referralParams?.utmMedium ?? ''}
                        onChange={(e) =>
                          updateForm('referralParams', {
                            ...(form.referralParams ?? {}),
                            utmMedium: e.target.value,
                          })
                        }
                        placeholder="cpc"
                        className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="font-label text-label-sm">utm_campaign</label>
                      <input
                        type="text"
                        value={form.referralParams?.utmCampaign ?? ''}
                        onChange={(e) =>
                          updateForm('referralParams', {
                            ...(form.referralParams ?? {}),
                            utmCampaign: e.target.value,
                          })
                        }
                        placeholder="spring_promo"
                        className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>
    </form>
  );
}
