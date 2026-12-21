import { useEffect, useState } from 'react';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { Card, KpiCard } from '../components/ui';

interface PlatformAnalyticsResponse {
  totals: {
    totalAgencies: number;
    archivedAgencies: number;
    totalUsers: number;
    totalOffers: number;
    totalPublishers: number;
    totalDomains: number;
    monthlyClicks: number;
    totalConversions: number;
    approvedConversions: number;
    totalRevenueMinor: number;
    totalPayoutMinor: number;
  };
  auditLogs: Array<{
    id: string;
    action: string;
    entity_type: string;
    entity_id: string;
    actor_role: string;
    ip: string;
    created_at: string;
    account_name: string | null;
    account_code: string | null;
  }>;
}

export function PlatformAnalyticsPage() {
  const [data, setData] = useState<PlatformAnalyticsResponse | null>(null);

  useEffect(() => {
    void apiRequest<PlatformAnalyticsResponse>('/platform/analytics').then(setData);
  }, []);

  if (!data) {
    return <Card><div className="h-32 animate-pulse" /></Card>;
  }

  const t = data.totals;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Platform Analytics</h1>
        <p className="text-body-sm text-surface-variant">
          Global usage metrics across all agencies and recent cross-tenant audit activity.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Active / Archived Agencies" value={`${t.totalAgencies} / ${t.archivedAgencies}`} icon="domain" />
        <KpiCard label="Monthly Clicks (All)" value={t.monthlyClicks.toLocaleString()} icon="ads_click" />
        <KpiCard label="Approved Conversions" value={`${t.approvedConversions.toLocaleString()} / ${t.totalConversions.toLocaleString()}`} icon="check_circle" />
        <KpiCard label="Platform Gross Revenue" value={formatMoney(t.totalRevenueMinor, 'PKR')} icon="payments" />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card>
          <div className="text-label-sm text-surface-variant">Total Users</div>
          <div className="font-headline text-headline-md mt-1">{t.totalUsers.toLocaleString()}</div>
        </Card>
        <Card>
          <div className="text-label-sm text-surface-variant">Total Offers</div>
          <div className="font-headline text-headline-md mt-1">{t.totalOffers.toLocaleString()}</div>
        </Card>
        <Card>
          <div className="text-label-sm text-surface-variant">Total Publishers</div>
          <div className="font-headline text-headline-md mt-1">{t.totalPublishers.toLocaleString()}</div>
        </Card>
        <Card>
          <div className="text-label-sm text-surface-variant">Total Domains</div>
          <div className="font-headline text-headline-md mt-1">{t.totalDomains.toLocaleString()}</div>
        </Card>
      </div>

      <Card>
        <h2 className="font-headline text-headline-md mb-3">Recent Platform &amp; Agency Audit Log</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                <th className="py-2 text-start">Time</th>
                <th className="py-2 text-start">Agency</th>
                <th className="py-2 text-start">Action</th>
                <th className="py-2 text-start">Role</th>
                <th className="py-2 text-start">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {data.auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-surface-variant">No audit logs yet.</td>
                </tr>
              ) : (
                data.auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 text-xs text-surface-variant whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2">{log.account_name ? `${log.account_name} (${log.account_code})` : 'Platform'}</td>
                    <td className="py-2 font-mono text-xs">{log.action}</td>
                    <td className="py-2 text-xs">{log.actor_role}</td>
                    <td className="py-2 font-mono text-xs text-surface-variant">{log.ip || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
