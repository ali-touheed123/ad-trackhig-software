import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { Card, StatusPill } from '../../components/ui';

interface PlanBillingData {
  plan: {
    name: string;
    priceMinor: number;
    currency: string;
    monthlyClickQuota: number | null;
    monthlyClicks: number;
    quotaPct: number;
    quotaWarning: boolean;
    quotaBehavior: string;
    domainLimit: number | null;
    domainsCount: number;
    publisherLimit: number | null;
    publishersCount: number;
  };
  invoices: Array<{
    id: string;
    display_code: string;
    period_start: string;
    period_end: string;
    amount_minor: number;
    currency: string;
    status: string;
  }>;
}

export function PlanBillingTab() {
  const [data, setData] = useState<PlanBillingData | null>(null);

  useEffect(() => {
    void apiRequest<PlanBillingData>('/settings/plan')
      .then(setData)
      .catch(() => undefined);
  }, []);

  if (!data) {
    return (
      <Card>
        <div className="h-32 animate-pulse rounded bg-surface-container" />
      </Card>
    );
  }

  const { plan, invoices } = data;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-headline text-headline-md">Plan & Billing</h2>
            <p className="text-body-sm text-surface-variant">
              Current plan: <span className="font-semibold">{plan.name}</span> (${(plan.priceMinor / 100).toFixed(2)}/mo)
            </p>
          </div>
          {plan.quotaWarning && <StatusPill status="pending" label={`${plan.quotaPct}% quota used`} />}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-body-sm">
          <div className="rounded border border-outline-variant p-3">
            <div className="text-label-sm text-surface-variant">Monthly Clicks</div>
            <div className="font-headline text-headline-sm mt-1">
              {plan.monthlyClicks.toLocaleString()} / {plan.monthlyClickQuota?.toLocaleString() ?? '∞'}
            </div>
          </div>
          <div className="rounded border border-outline-variant p-3">
            <div className="text-label-sm text-surface-variant">Domains</div>
            <div className="font-headline text-headline-sm mt-1">
              {plan.domainsCount} / {plan.domainLimit ?? '∞'}
            </div>
          </div>
          <div className="rounded border border-outline-variant p-3">
            <div className="text-label-sm text-surface-variant">Publishers</div>
            <div className="font-headline text-headline-sm mt-1">
              {plan.publishersCount} / {plan.publisherLimit ?? '∞'}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <h3 className="font-headline text-headline-sm mb-3">Platform Invoices</h3>
        <div className="divide-y divide-outline-variant text-body-sm">
          {invoices.length === 0 ? (
            <p className="text-surface-variant">No invoices yet.</p>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="py-2 flex items-center justify-between">
                <span className="font-mono">{inv.display_code} ({inv.period_start})</span>
                <div className="flex items-center gap-3">
                  <span className="font-mono">${(inv.amount_minor / 100).toFixed(2)}</span>
                  <StatusPill
                    status={inv.status === 'paid' ? 'active' : inv.status === 'overdue' ? 'error' : 'pending'}
                    label={inv.status}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
