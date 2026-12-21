import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface OperatorSummary {
  mrrMinor: number;
  activeOperators: number;
  trialOperators: number;
  suspendedOperators: number;
  overdueInvoicesCount: number;
}

interface OperatorRow {
  id: string;
  displayCode: string;
  name: string;
  subdomain: string | null;
  subdomainEnabled: boolean;
  rootDomain: string;
  status: string;
  planName: string;
  mrrMinor: number;
  currency: string;
  monthlyClicks: number;
  monthlyClickQuota: number | null;
  quotaPct: number;
  quotaWarning: boolean;
  nextInvoice: { display_code: string; status: string; due_at: string; amount_minor: number } | null;
}

interface PlanRow {
  id: string;
  name: string;
  price_minor: number;
  currency?: string;
}

function formatMoney(minor: number, currency = 'PKR') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100);
}

export function PlatformOperatorsPage() {
  const { showToast } = useToast();
  const [summary, setSummary] = useState<OperatorSummary | null>(null);
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [showNew, setShowNew] = useState(false);

  const [name, setName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [subdomainEdited, setSubdomainEdited] = useState(false);
  const [subStatus, setSubStatus] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
    rootDomain?: string;
  }>({ checking: false });
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [planId, setPlanId] = useState('');

  const toSlug = (val: string) =>
    val
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

  useEffect(() => {
    if (!showNew) return;
    const slug = subdomain.trim();
    if (!slug) {
      setSubStatus({ checking: false });
      return;
    }
    setSubStatus((prev) => ({ ...prev, checking: true }));
    const timer = window.setTimeout(() => {
      void apiRequest<{ available: boolean; reason?: string; rootDomain: string }>(
        `/platform/subdomains/check?slug=${encodeURIComponent(slug)}`,
      )
        .then((res) =>
          setSubStatus({
            checking: false,
            available: res.available,
            reason: res.reason,
            rootDomain: res.rootDomain,
          }),
        )
        .catch(() => setSubStatus({ checking: false }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [subdomain, showNew]);

  const load = async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (q) params.set('q', q);
      const [opRes, planRes] = await Promise.all([
        apiRequest<{ summary: OperatorSummary; data: OperatorRow[] }>(`/platform/operators?${params.toString()}`),
        apiRequest<{ data: PlanRow[] }>('/platform/plans'),
      ]);
      setSummary(opRes.summary);
      setOperators(opRes.data);
      setPlans(planRes.data);
      if (!planId && planRes.data[0]) setPlanId(planRes.data[0].id);
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to load operators', tone: 'error' });
    }
  };

  useEffect(() => {
    void load();
  }, [statusFilter]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/platform/operators', {
        method: 'POST',
        body: JSON.stringify({
          name,
          subdomain: subdomain.trim() || undefined,
          ownerName,
          ownerEmail,
          ownerPassword: ownerPassword || undefined,
          planId,
        }),
      });
      setName('');
      setSubdomain('');
      setSubdomainEdited(false);
      setOwnerName('');
      setOwnerEmail('');
      setOwnerPassword('');
      setShowNew(false);
      showToast({ message: 'Operator created with subdomain', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to create operator', tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Operators</h1>
          <p className="text-body-sm text-surface-variant">
            Manage tenant accounts, plan quotas, and monthly recurring revenue.
          </p>
        </div>
        <Button onClick={() => setShowNew((v) => !v)}>{showNew ? 'Cancel' : 'New operator'}</Button>
      </div>

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <div className="text-label-sm text-surface-variant">MRR</div>
            <div className="font-headline text-headline-lg mt-1">{formatMoney(summary.mrrMinor)}</div>
          </Card>
          <Card>
            <div className="text-label-sm text-surface-variant">Active Operators</div>
            <div className="font-headline text-headline-lg mt-1">{summary.activeOperators}</div>
          </Card>
          <Card>
            <div className="text-label-sm text-surface-variant">Trials / Suspended</div>
            <div className="font-headline text-headline-lg mt-1">
              {summary.trialOperators} / {summary.suspendedOperators}
            </div>
          </Card>
          <Card>
            <div className="text-label-sm text-surface-variant">Overdue Invoices</div>
            <div className="font-headline text-headline-lg mt-1">{summary.overdueInvoicesCount}</div>
          </Card>
        </div>
      )}

      {showNew && (
        <Card>
          <h2 className="font-headline text-headline-md mb-4">Add New Client / Operator</h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">Company / Agency Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Hashim Marketing"
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (!subdomainEdited) {
                    setSubdomain(toSlug(v));
                  }
                }}
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
              />
            </div>
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">
                Subdomain URL{' '}
                {subStatus.checking ? (
                  <span className="text-surface-variant font-normal">(checking…)</span>
                ) : subStatus.available === true ? (
                  <span className="text-teal font-normal">(available)</span>
                ) : subStatus.available === false ? (
                  <span className="text-red-500 font-normal">({subStatus.reason || 'unavailable'})</span>
                ) : null}
              </label>
              <div className="flex items-center rounded-md border border-outline-variant bg-surface overflow-hidden">
                <input
                  type="text"
                  required
                  placeholder="hashim-marketing"
                  value={subdomain}
                  onChange={(e) => {
                    setSubdomainEdited(true);
                    setSubdomain(toSlug(e.target.value));
                  }}
                  className="w-full bg-transparent text-surface-on-surface px-3 py-2 font-mono text-body-sm focus:outline-none"
                />
                <span className="px-2 py-2 bg-surface-low text-xs font-mono text-surface-variant border-s border-outline-variant shrink-0">
                  .{subStatus.rootDomain ?? 'hadicpanetwork.com'}
                </span>
              </div>
            </div>
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">Owner Full Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Ahmed Khan"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
              />
            </div>
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">Owner Login Email</label>
              <input
                type="email"
                required
                placeholder="owner@agency.com"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
              />
            </div>
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">
                Initial Password <span className="text-surface-variant font-normal">(min 8 chars, optional)</span>
              </label>
              <input
                type="password"
                placeholder="Set login password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
              />
            </div>
            <div>
              <label className="block text-label-md text-surface-on-surface mb-1">Subscription Plan</label>
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatMoney(p.price_minor, p.currency ?? 'PKR')}/mo)
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button type="submit">Create operator</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <input
            type="text"
            placeholder="Search name or code..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-1.5 text-body-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-1.5 text-body-sm"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="suspended">Suspended</option>
            <option value="archived">Archived</option>
          </select>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Apply
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                <th className="py-2 text-start">Operator</th>
                <th className="py-2 text-start">Plan</th>
                <th className="py-2 text-start">Status</th>
                <th className="py-2 text-start">MRR</th>
                <th className="py-2 text-start">Monthly Usage</th>
                <th className="py-2 text-start">Next Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {operators.map((op) => (
                <tr key={op.id}>
                  <td className="py-3">
                    <Link to={`/platform/operators/${op.id}`} className="font-medium text-primary hover:underline">
                      {op.name}
                    </Link>
                    <div className="font-mono text-xs text-surface-variant">
                      {op.displayCode}
                      {op.subdomain && (
                        <>
                          {' · '}
                          <a
                            href={`https://${op.subdomain}.${op.rootDomain}/login`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline"
                          >
                            {op.subdomain}.{op.rootDomain}
                          </a>
                          {!op.subdomainEnabled && ' (disabled)'}
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-3">{op.planName}</td>
                  <td className="py-3">
                    <StatusPill
                      status={op.status === 'suspended' ? 'error' : op.status === 'trial' ? 'pending' : 'active'}
                      label={op.status}
                    />
                  </td>
                  <td className="py-3 font-mono">{formatMoney(op.mrrMinor, op.currency)}</td>
                  <td className="py-3 min-w-[180px]">
                    <div className="flex justify-between text-xs mb-1">
                      <span>{op.monthlyClicks.toLocaleString()}</span>
                      <span>
                        {op.monthlyClickQuota ? op.monthlyClickQuota.toLocaleString() : 'Unlimited'} ({op.quotaPct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded bg-surface-container overflow-hidden">
                      <div
                        className={`h-full ${op.quotaWarning ? 'bg-amber-500' : 'bg-primary'}`}
                        style={{ width: `${Math.min(100, op.quotaPct)}%` }}
                      />
                    </div>
                  </td>
                  <td className="py-3 text-xs">
                    {statusFilter === 'archived' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await apiRequest(`/platform/operators/${op.id}/restore`, {
                            method: 'POST',
                            body: JSON.stringify({}),
                          });
                          showToast({ message: `Restored ${op.name}`, tone: 'success' });
                          await load();
                        }}
                      >
                        Restore
                      </Button>
                    ) : op.nextInvoice ? (
                      `${op.nextInvoice.display_code} (${op.nextInvoice.status})`
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
