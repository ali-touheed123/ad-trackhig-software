import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiRequest, setStoredAuth } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface OperatorDetail {
  id: string;
  display_code: string;
  name: string;
  brand_name: string;
  subdomain: string | null;
  subdomain_enabled: boolean;
  status: string;
  suspended_reason: string | null;
  plan_id: string | null;
  plan_name: string | null;
  price_minor: number | null;
  monthly_click_quota: number | null;
  domain_limit: number | null;
  publisher_limit: number | null;
  monthlyClicks: number;
  quotaPct: number;
  quotaWarning: boolean;
  domainsCount: number;
  publishersCount: number;
}

export function PlatformOperatorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const { showToast } = useToast();

  const [operator, setOperator] = useState<OperatorDetail | null>(null);
  const [plans, setPlans] = useState<Array<{ id: string; name: string }>>([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [suspendReason, setSuspendReason] = useState('');
  const [editSubdomain, setEditSubdomain] = useState('');
  const [payAmount, setPayAmount] = useState('5000');
  const [payRef, setPayRef] = useState('');

  const load = async () => {
    if (!id) return;
    const [detRes, plansRes] = await Promise.all([
      apiRequest<{
        operator: OperatorDetail;
        invoices: Array<Record<string, unknown>>;
        payments: Array<Record<string, unknown>>;
      }>(`/platform/operators/${id}`),
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/platform/plans'),
    ]);
    setOperator(detRes.operator);
    setEditSubdomain(detRes.operator.subdomain ?? '');
    setInvoices(detRes.invoices);
    setPayments(detRes.payments);
    setPlans(plansRes.data);
  };

  useEffect(() => {
    void load();
  }, [id]);

  const handlePlanChange = async (planId: string) => {
    await apiRequest(`/platform/operators/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ planId }),
    });
    showToast({ message: 'Operator plan updated', tone: 'success' });
    await load();
  };

  const handleSaveSubdomain = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/platform/operators/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ subdomain: editSubdomain.trim().toLowerCase() }),
      });
      showToast({ message: 'Subdomain updated', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to update subdomain', tone: 'error' });
    }
  };

  const handleToggleSubdomain = async () => {
    if (!operator) return;
    await apiRequest(`/platform/operators/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ subdomainEnabled: !operator.subdomain_enabled }),
    });
    showToast({
      message: operator.subdomain_enabled ? 'Subdomain disabled' : 'Subdomain enabled',
      tone: 'info',
    });
    await load();
  };

  const handleArchiveOperator = async () => {
    if (!operator || !window.confirm(`Archive "${operator.name}"? This suspends login and disables its subdomain while preserving audit & ledger records.`)) {
      return;
    }
    await apiRequest(`/platform/operators/${id}`, { method: 'DELETE' });
    showToast({ message: 'Operator archived', tone: 'info' });
    navigate('/platform/operators');
  };

  const handleSuspend = async () => {
    const reason = suspendReason.trim() || 'Suspended by platform owner';
    await apiRequest(`/platform/operators/${id}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    showToast({ message: 'Operator suspended', tone: 'info' });
    await load();
  };

  const handleReactivate = async () => {
    await apiRequest(`/platform/operators/${id}/reactivate`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    showToast({ message: 'Operator reactivated', tone: 'success' });
    await load();
  };

  const handleLoginAs = async () => {
    const res = await apiRequest<{ accessToken: string }>(`/platform/operators/${id}/login-as`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setStoredAuth(res.accessToken, null);
    await refreshMe();
    navigate('/app');
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    const pkr = Number(payAmount);
    if (!Number.isFinite(pkr) || pkr <= 0) {
      showToast({ message: 'Enter a valid amount in PKR', tone: 'error' });
      return;
    }
    await apiRequest(`/platform/operators/${id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountMinor: Math.round(pkr * 100),
        currency: 'PKR',
        method: 'bank_transfer',
        reference: payRef,
      }),
    });
    setPayRef('');
    showToast({ message: 'Payment recorded', tone: 'success' });
    await load();
  };

  if (!operator) {
    return <Card><div className="h-32 animate-pulse" /></Card>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-headline text-headline-lg text-surface-on-surface">{operator.name}</h1>
            <StatusPill
              status={operator.status === 'suspended' ? 'error' : 'active'}
              label={operator.status}
            />
          </div>
          <p className="font-mono text-xs text-surface-variant">
            {operator.display_code}
            {operator.subdomain && (
              <>
                {' · '}
                <a
                  href={`https://${operator.subdomain}.hadicpanetwork.com/login`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline"
                >
                  {operator.subdomain}.hadicpanetwork.com
                </a>
                {!operator.subdomain_enabled && ' (disabled)'}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void handleLoginAs()}>
            Log in as owner
          </Button>
          {operator.status === 'suspended' ? (
            <Button onClick={() => void handleReactivate()}>Reactivate</Button>
          ) : (
            <Button variant="danger" onClick={() => void handleSuspend()}>
              Suspend
            </Button>
          )}
          <Button variant="ghost" onClick={() => void handleArchiveOperator()}>
            Archive
          </Button>
        </div>
      </div>

      {operator.status === 'suspended' && operator.suspended_reason && (
        <Card className="border-red-300 bg-red-50 dark:bg-red-950/30">
          <div className="text-body-sm font-medium">Suspended reason: {operator.suspended_reason}</div>
        </Card>
      )}

      {operator.quotaWarning && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/30">
          <div className="text-body-sm font-medium">
            Quota warning: {operator.quotaPct}% of monthly click quota used.
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="text-label-sm text-surface-variant">Monthly Clicks</div>
          <div className="font-headline text-headline-md mt-1">
            {operator.monthlyClicks.toLocaleString()} /{' '}
            {operator.monthly_click_quota?.toLocaleString() ?? '∞'} ({operator.quotaPct}%)
          </div>
        </Card>
        <Card>
          <div className="text-label-sm text-surface-variant">Domains</div>
          <div className="font-headline text-headline-md mt-1">
            {operator.domainsCount} / {operator.domain_limit ?? '∞'}
          </div>
        </Card>
        <Card>
          <div className="text-label-sm text-surface-variant">Publishers</div>
          <div className="font-headline text-headline-md mt-1">
            {operator.publishersCount} / {operator.publisher_limit ?? '∞'}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="font-headline text-headline-md mb-3">Plan & Controls</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-label-md mb-1">Assigned plan</label>
            <select
              value={operator.plan_id ?? ''}
              onChange={(e) => void handlePlanChange(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-label-md mb-1">Suspension reason (if suspending)</label>
            <input
              type="text"
              placeholder="e.g. Overdue invoice"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>
          <form onSubmit={handleSaveSubdomain} className="md:col-span-2 flex flex-wrap items-end gap-3 pt-2 border-t border-outline-variant">
            <div className="flex-1 min-w-[220px]">
              <label className="block text-label-md mb-1">Agency Subdomain</label>
              <div className="flex items-center rounded-md border border-outline-variant bg-surface overflow-hidden">
                <input
                  type="text"
                  required
                  value={editSubdomain}
                  onChange={(e) => setEditSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  placeholder="agency-slug"
                  className="w-full bg-transparent px-3 py-2 font-mono text-body-sm focus:outline-none"
                />
                <span className="px-2 py-2 bg-surface-low text-xs font-mono text-surface-variant border-s border-outline-variant">
                  .hadicpanetwork.com
                </span>
              </div>
            </div>
            <Button type="submit" variant="secondary">Save subdomain</Button>
            <Button type="button" variant="secondary" onClick={() => void handleToggleSubdomain()}>
              {operator.subdomain_enabled ? 'Disable subdomain' : 'Enable subdomain'}
            </Button>
          </form>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h2 className="font-headline text-headline-md mb-3">Recent Invoices</h2>
          <div className="divide-y divide-outline-variant text-body-sm">
            {invoices.length === 0 ? (
              <p className="text-surface-variant">No invoices yet.</p>
            ) : (
              invoices.map((inv) => (
                <div key={String(inv.id)} className="py-2 flex justify-between">
                  <span className="font-mono">{String(inv.display_code)}</span>
                  <span>
                    PKR {(Number(inv.amount_minor) / 100).toLocaleString()} · {String(inv.status)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <h2 className="font-headline text-headline-md mb-3">Payments Received (Bank / Manual)</h2>
          <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-[130px_1fr_auto] gap-2 items-end mb-4">
            <div>
              <label className="block text-label-sm text-surface-variant mb-1">Amount (PKR)</label>
              <input
                type="number"
                required
                min={1}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="e.g. 5000"
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-2 py-1.5 text-body-sm"
              />
            </div>
            <div>
              <label className="block text-label-sm text-surface-variant mb-1">Reference</label>
              <input
                type="text"
                required
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Bank / JazzCash / USDT ref"
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-2 py-1.5 text-body-sm"
              />
            </div>
            <Button type="submit" size="sm">Record</Button>
          </form>
          <div className="divide-y divide-outline-variant text-body-sm">
            {payments.map((p) => (
              <div key={String(p.id)} className="py-2 flex justify-between">
                <span>{String(p.method)} · {String(p.reference ?? '—')}</span>
                <span className="font-mono">PKR {(Number(p.amount_minor) / 100).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
