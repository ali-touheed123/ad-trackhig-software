import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest, getStoredToken } from '../lib/api';
import { useRange } from '../stores/useRange';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Icon,
  KpiCard,
  KpiSkeleton,
  LineChartCard,
  Tabs,
} from '../components/ui';

interface OverviewResponse {
  kpis: {
    clicks: number;
    conversions: number;
    cr: number;
    revenueMinor: number;
    payoutMinor: number;
    profitMinor: number;
    marginPct: number;
  };
  previousKpis?: {
    clicks: number;
    conversions: number;
    cr: number;
    revenueMinor: number;
    payoutMinor: number;
    profitMinor: number;
  };
  deltas?: Record<string, number>;
  trend: Array<{
    bucket: string;
    clicks: number;
    conversions: number;
    revenueMinor: number;
    profitMinor: number;
  }>;
  topOffers: Array<{
    offerId: string;
    name: string;
    displayCode: string;
    clicks: number;
    conversions: number;
    revenueMinor: number;
    profitMinor: number;
  }>;
  topPublishers: Array<{
    publisherId: string;
    name: string;
    displayCode: string;
    clicks: number;
    conversions: number;
    revenueMinor: number;
    payoutMinor: number;
  }>;
  alerts: {
    expiringOffers: Array<{ id: string; name: string; display_code: string; expires_at: string }>;
    failingDomains: Array<{ id: string; name: string; status: string }>;
    postbackFailures: Array<{ id: string; click_id: string }>;
  };
}

function fmtDelta(v: number | undefined): string | undefined {
  if (v === undefined) return undefined;
  return `${v >= 0 ? '+' : ''}${v}%`;
}

export function OverviewPage() {
  const range = useRange();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [granularity, setGranularity] = useState<'date' | 'hour'>('date');
  const [chartMetric, setChartMetric] = useState<'clicks' | 'conversions' | 'revenueMinor' | 'profitMinor'>('clicks');
  const [offerQuery, setOfferQuery] = useState('');
  const [pubQuery, setPubQuery] = useState('');
  const [setupCounts, setSetupCounts] = useState<{
    domains: number;
    activeDomains: number;
    networks: number;
    offers: number;
    publishers: number;
  } | null>(null);
  const [hideGuide, setHideGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ba_hide_quickstart_v1') === '1';
    } catch {
      return false;
    }
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        from: range.from,
        to: range.to,
        tz: range.tz,
        granularity,
      });
      const [res, domRes, netRes, offRes, pubRes] = await Promise.all([
        apiRequest<OverviewResponse>(`/overview?${qs.toString()}`),
        apiRequest<{ data: Array<{ status: string }>; total: number }>('/domains?pageSize=20').catch(() => null),
        apiRequest<{ total: number }>('/networks?pageSize=1').catch(() => null),
        apiRequest<{ total: number }>('/offers?pageSize=1').catch(() => null),
        apiRequest<{ total: number }>('/publishers?pageSize=1').catch(() => null),
      ]);
      setData(res);
      if (domRes || netRes || offRes || pubRes) {
        setSetupCounts({
          domains: domRes?.total ?? 0,
          activeDomains: domRes?.data.filter((d) => d.status === 'active').length ?? 0,
          networks: netRes?.total ?? 0,
          offers: offRes?.total ?? 0,
          publishers: pubRes?.total ?? 0,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, range.tz, granularity]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExportCsv = async () => {
    const apiBase = import.meta.env.VITE_API_URL ?? '/api/v1';
    const token = getStoredToken();
    const res = await fetch(`${apiBase}/reports/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        format: 'csv',
        groupBy: ['date'],
        metrics: ['clicks', 'conversions', 'revenueMinor', 'payoutMinor', 'profitMinor'],
        range: { from: range.from, to: range.to },
        tz: range.tz,
      }),
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `overview-${range.from}-${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (error) {
    return <ErrorState description={error} onRetry={load} />;
  }

  return (
    <div className="flex flex-col gap-gutter-2xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-lg">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Overview</h1>
          <p className="font-body text-body-md text-surface-variant">
            Performance metrics for {range.from} – {range.to} ({range.tz})
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={handleExportCsv}
          leftIcon={<Icon name="download" className="text-headline-md" />}
        >
          Export CSV
        </Button>
      </div>

      {!hideGuide && setupCounts && (
        <Card
          title="Quick Start Guide"
          subtitle="Follow these 4 steps to start tracking live clicks and conversions"
          action={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setHideGuide(true);
                try {
                  localStorage.setItem('ba_hide_quickstart_v1', '1');
                } catch {
                  // ignore
                }
              }}
            >
              Hide
            </Button>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
            {[
              {
                step: '1. Tracking Domain',
                done: setupCounts.activeDomains > 0,
                partial: setupCounts.domains > 0 && setupCounts.activeDomains === 0,
                desc:
                  setupCounts.activeDomains > 0
                    ? 'Domain DNS verified and ready.'
                    : setupCounts.domains > 0
                      ? 'Domain added — point DNS to activate, or use your workspace domain.'
                      : 'Connect a Namecheap/custom domain or use your workspace domain.',
                to: '/app/domains',
                cta: setupCounts.domains > 0 ? 'Verify DNS' : 'Add domain',
              },
              {
                step: '2. Ad Network',
                done: setupCounts.networks > 0,
                partial: false,
                desc: 'Add the advertiser or network where your offers come from.',
                to: '/app/networks',
                cta: setupCounts.networks > 0 ? 'View networks' : 'Add network',
              },
              {
                step: '3. Create Offer',
                done: setupCounts.offers > 0,
                partial: false,
                desc: 'Set destination URL, payout, and tracking domain.',
                to: setupCounts.offers > 0 ? '/app/offers' : '/app/offers/new',
                cta: setupCounts.offers > 0 ? 'View offers' : 'Create offer',
              },
              {
                step: '4. Publisher & Link',
                done: setupCounts.publishers > 0,
                partial: false,
                desc: 'Add a publisher and copy their live tracking link from Offers.',
                to: '/app/publishers',
                cta: setupCounts.publishers > 0 ? 'Manage publishers' : 'Add publisher',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="flex flex-col justify-between gap-gutter-sm p-gutter-md rounded-md bg-surface-low border border-outline-variant"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-surface-on-surface">{item.step}</span>
                    {item.done ? (
                      <Badge tone="teal">Done</Badge>
                    ) : item.partial ? (
                      <Badge tone="amber">DNS Pending</Badge>
                    ) : (
                      <Badge tone="neutral">Next</Badge>
                    )}
                  </div>
                  <p className="font-body text-body-xs text-surface-variant">{item.desc}</p>
                </div>
                <Link
                  to={item.to}
                  className="font-label text-label-sm text-brand-primary hover:underline inline-flex items-center gap-1"
                >
                  {item.cta}
                  <Icon name="arrow_forward" className="text-body-sm" />
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}

      {loading || !data ? (
        <KpiSkeleton count={6} className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6" />
      ) : (
        <>
          <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-gutter-md">
            <KpiCard
              label="Clicks"
              value={data.kpis.clicks.toLocaleString()}
              comparison={`vs ${data.previousKpis?.clicks.toLocaleString() ?? 0}`}
              delta={fmtDelta(data.deltas?.clicks)}
              deltaTone={(data.deltas?.clicks ?? 0) >= 0 ? 'positive' : 'negative'}
              accent="blue"
              icon="ads_click"
            />
            <KpiCard
              label="Conversions"
              value={data.kpis.conversions.toLocaleString()}
              comparison={`vs ${data.previousKpis?.conversions.toLocaleString() ?? 0}`}
              delta={fmtDelta(data.deltas?.conversions)}
              deltaTone={(data.deltas?.conversions ?? 0) >= 0 ? 'positive' : 'negative'}
              accent="teal"
              icon="check_circle"
            />
            <KpiCard
              label="Conv. rate"
              value={`${data.kpis.cr.toFixed(2)}%`}
              comparison={`vs ${data.previousKpis?.cr.toFixed(2) ?? '0.00'}%`}
              delta={fmtDelta(data.deltas?.cr)}
              accent="violet"
              icon="percent"
            />
            <KpiCard
              label="Revenue"
              value={formatMoney(data.kpis.revenueMinor, 'PKR')}
              comparison={`vs ${formatMoney(data.previousKpis?.revenueMinor ?? 0, 'PKR')}`}
              delta={fmtDelta(data.deltas?.revenueMinor)}
              accent="primary"
              icon="payments"
            />
            <KpiCard
              label="Payout"
              value={formatMoney(data.kpis.payoutMinor, 'PKR')}
              comparison={`vs ${formatMoney(data.previousKpis?.payoutMinor ?? 0, 'PKR')}`}
              delta={fmtDelta(data.deltas?.payoutMinor)}
              accent="amber"
              icon="account_balance_wallet"
            />
            <KpiCard
              variant="hero"
              label={`Profit (${data.kpis.marginPct.toFixed(1)}%)`}
              value={formatMoney(data.kpis.profitMinor, 'PKR')}
              comparison={`vs ${formatMoney(data.previousKpis?.profitMinor ?? 0, 'PKR')}`}
              delta={fmtDelta(data.deltas?.profitMinor)}
              icon="trending_up"
            />
          </section>

          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <Tabs
              value={chartMetric}
              onChange={(v) => setChartMetric(v as typeof chartMetric)}
              items={[
                { id: 'clicks', label: 'Clicks' },
                { id: 'conversions', label: 'Conversions' },
                { id: 'revenueMinor', label: 'Revenue' },
                { id: 'profitMinor', label: 'Profit' },
              ]}
            />
            <Tabs
              value={granularity}
              onChange={(v) => setGranularity(v as 'date' | 'hour')}
              items={[
                { id: 'date', label: 'Daily' },
                { id: 'hour', label: 'Hourly' },
              ]}
            />
          </div>

          <LineChartCard
            title="Performance Trend"
            subtitle={`Grouped by ${granularity}`}
            data={data.trend}
            xKey="bucket"
            yKey={chartMetric}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-xl">
            <Card
              title="Top Offers"
              action={
                <Link to="/app/offers" className="text-label-sm text-primary hover:underline">
                  All →
                </Link>
              }
            >
              <input
                type="search"
                value={offerQuery}
                onChange={(e) => setOfferQuery(e.target.value)}
                placeholder="Name or ID…"
                className="w-full mb-2 rounded-md bg-surface border border-outline-variant px-2 py-1 font-body text-body-sm"
              />
              <div className="divide-y divide-outline-variant text-body-sm">
                {data.topOffers.length === 0 ? (
                  <p className="text-surface-variant py-4">No offer traffic in this range.</p>
                ) : (
                  data.topOffers
                    .filter(
                      (o) =>
                        !offerQuery.trim() ||
                        o.name.toLowerCase().includes(offerQuery.toLowerCase()) ||
                        o.displayCode.toLowerCase().includes(offerQuery.toLowerCase()),
                    )
                    .map((o) => (
                      <div key={o.offerId} className="py-2 flex items-center justify-between gap-2">
                        <span className="truncate font-label text-surface-on-surface">{o.name}</span>
                        <span className="font-mono text-mono-xs tabular-nums shrink-0">
                          {o.clicks.toLocaleString()} clk · {formatMoney(o.revenueMinor, 'PKR')}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </Card>

            <Card
              title="Top Publishers"
              action={
                <Link to="/app/publishers" className="text-label-sm text-primary hover:underline">
                  All →
                </Link>
              }
            >
              <input
                type="search"
                value={pubQuery}
                onChange={(e) => setPubQuery(e.target.value)}
                placeholder="Name or ID…"
                className="w-full mb-2 rounded-md bg-surface border border-outline-variant px-2 py-1 font-body text-body-sm"
              />
              <div className="divide-y divide-outline-variant text-body-sm">
                {data.topPublishers.length === 0 ? (
                  <p className="text-surface-variant py-4">No publisher traffic in this range.</p>
                ) : (
                  data.topPublishers
                    .filter(
                      (p) =>
                        !pubQuery.trim() ||
                        p.name.toLowerCase().includes(pubQuery.toLowerCase()) ||
                        p.displayCode.toLowerCase().includes(pubQuery.toLowerCase()),
                    )
                    .map((p) => (
                      <div key={p.publisherId} className="py-2 flex items-center justify-between gap-2">
                        <span className="truncate font-label text-surface-on-surface">{p.name}</span>
                        <span className="font-mono text-mono-xs tabular-nums shrink-0">
                          {p.clicks.toLocaleString()} clk · {formatMoney(p.payoutMinor, 'PKR')}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </Card>

            <Card
              title="Traffic & Alerts"
              action={
                <Link to="/app/traffic" className="text-label-sm text-primary hover:underline">
                  Latest clicks &amp; conv →
                </Link>
              }
            >
              <div className="flex flex-col gap-gutter-sm text-body-sm">
                <div className="flex items-center justify-between">
                  <span>Expiring offers (≤3d)</span>
                  <Badge tone={data.alerts.expiringOffers.length > 0 ? 'amber' : 'teal'}>
                    {data.alerts.expiringOffers.length}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>Failing domains</span>
                  <Badge tone={data.alerts.failingDomains.length > 0 ? 'amber' : 'teal'}>
                    {data.alerts.failingDomains.length}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>Failed postback forwards</span>
                  <Badge tone={data.alerts.postbackFailures.length > 0 ? 'amber' : 'teal'}>
                    {data.alerts.postbackFailures.length}
                  </Badge>
                </div>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
