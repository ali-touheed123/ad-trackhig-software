import { useCallback, useEffect, useState } from 'react';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { useRange } from '../stores/useRange';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  KpiCard,
  LineChartCard,
  Tabs,
  useToast,
} from '../components/ui';

interface PartnerHomeData {
  earnings: {
    todayMinor: number;
    thisMonthMinor: number;
    pendingMinor: number;
    paidMinor: number;
  };
  trend: Array<{ bucket: string; clicks: number; conversions: number; earningsMinor: number }>;
  publisherPublicId: string;
  canAddSubPublishers: boolean;
  recommendedOffers: Array<{
    id: string;
    publicId: string;
    displayCode: string;
    name: string;
    vertical: string;
    countries: string[];
    payoutMinor: number;
    currency: string;
    trackingHost: string;
  }>;
}

export function PartnerHomePage() {
  const range = useRange();
  const { showToast } = useToast();
  const [days, setDays] = useState<'7' | '14' | '30'>('7');
  const [data, setData] = useState<PartnerHomeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<PartnerHomeData>(`/partner/home?days=${days}&tz=${encodeURIComponent(range.tz)}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    }
  }, [days, range.tz]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState description={error} onRetry={load} />;
  if (!data) return <div className="font-body text-body-sm text-surface-variant">Loading dashboard…</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Dashboard</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Your earnings, click performance, and recommended offers.
          </p>
        </div>
        <Tabs
          value={days}
          onChange={(v) => setDays(v as '7' | '14' | '30')}
          items={[
            { id: '7', label: '7 days' },
            { id: '14', label: '14 days' },
            { id: '30', label: '30 days' },
          ]}
        />
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <KpiCard variant="hero" label="Today" value={formatMoney(data.earnings.todayMinor, 'PKR')} icon="today" />
        <KpiCard label="This month" value={formatMoney(data.earnings.thisMonthMinor, 'PKR')} accent="primary" icon="calendar_month" />
        <KpiCard label="Pending" value={formatMoney(data.earnings.pendingMinor, 'PKR')} accent="amber" icon="hourglass_top" />
        <KpiCard label="Paid" value={formatMoney(data.earnings.paidMinor, 'PKR')} accent="teal" icon="check_circle" />
      </section>

      <LineChartCard
        title="Clicks & Earnings Trend"
        subtitle={`Last ${days} days`}
        data={data.trend}
        xKey="bucket"
        yKey="clicks"
      />

      <Card title="Recommended Offers">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          {data.recommendedOffers.map((o) => {
            const link = `https://${o.trackingHost}/go-go?o=${o.publicId}&p=${data.publisherPublicId}`;
            return (
              <div
                key={o.id}
                className="p-gutter-md rounded-md bg-surface-low border border-outline-variant flex items-center justify-between gap-gutter-sm"
              >
                <div className="min-w-0">
                  <div className="font-label text-label-md text-surface-on-surface truncate">{o.name}</div>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Badge tone="primary">{formatMoney(o.payoutMinor, o.currency)}</Badge>
                    <Badge tone="neutral">{o.countries.join(', ')}</Badge>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    await navigator.clipboard.writeText(link).catch(() => undefined);
                    showToast({ message: 'Tracking link copied', tone: 'success' });
                  }}
                >
                  Copy link
                </Button>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
