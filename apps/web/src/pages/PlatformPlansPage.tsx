import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { Button, Card, useToast } from '../components/ui';

interface PlanRow {
  id: string;
  name: string;
  price_minor: number;
  currency: string;
  monthly_click_quota: number;
  domain_limit: number | null;
  publisher_limit: number | null;
  ai_assistant: 'none' | 'included' | 'priority';
  quota_behavior: 'warn' | 'stop';
}

function formatPkr(minor: number, currency = 'PKR') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'PKR',
    maximumFractionDigits: 0,
  }).format(minor / 100);
}

export function PlatformPlansPage() {
  const { showToast } = useToast();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [pricePkr, setPricePkr] = useState('5000');
  const [monthlyClickQuota, setMonthlyClickQuota] = useState('500000');
  const [domainLimit, setDomainLimit] = useState('5');
  const [publisherLimit, setPublisherLimit] = useState('50');
  const [quotaBehavior, setQuotaBehavior] = useState<'warn' | 'stop'>('warn');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const res = await apiRequest<{ data: PlanRow[] }>('/platform/plans');
    setPlans(res.data);
  };

  useEffect(() => {
    void load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setPricePkr('5000');
    setMonthlyClickQuota('500000');
    setDomainLimit('5');
    setPublisherLimit('50');
    setQuotaBehavior('warn');
  };

  const startEdit = (p: PlanRow) => {
    setEditingId(p.id);
    setName(p.name);
    setPricePkr(String(Math.round(p.price_minor / 100)));
    setMonthlyClickQuota(String(p.monthly_click_quota));
    setDomainLimit(p.domain_limit != null ? String(p.domain_limit) : '');
    setPublisherLimit(p.publisher_limit != null ? String(p.publisher_limit) : '');
    setQuotaBehavior(p.quota_behavior);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedPrice = Number(pricePkr);
    const parsedClicks = Number(monthlyClickQuota);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      showToast({ message: 'Enter a valid monthly price in PKR', tone: 'error' });
      return;
    }
    if (!Number.isFinite(parsedClicks) || parsedClicks < 1000) {
      showToast({ message: 'Monthly click limit must be at least 1,000', tone: 'error' });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        priceMinor: Math.round(parsedPrice * 100),
        currency: 'PKR',
        monthlyClickQuota: Math.round(parsedClicks),
        domainLimit: domainLimit.trim() === '' ? null : Number(domainLimit),
        publisherLimit: publisherLimit.trim() === '' ? null : Number(publisherLimit),
        quotaBehavior,
      };

      if (editingId) {
        await apiRequest(`/platform/plans/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast({ message: `Plan "${payload.name}" updated`, tone: 'success' });
      } else {
        await apiRequest('/platform/plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast({ message: `Plan "${payload.name}" created`, tone: 'success' });
      }
      resetForm();
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to save plan', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Plans &amp; Pricing (PKR)</h1>
        <p className="text-body-sm text-surface-variant">
          Set your own monthly subscription prices in PKR and choose how many clicks, domains, and publishers each client gets.
        </p>
      </div>

      <Card>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-headline text-headline-md">
            {editingId ? 'Edit Plan' : 'Create New Plan'}
          </h2>
          {editingId && (
            <Button variant="ghost" size="sm" onClick={resetForm}>
              Cancel edit
            </Button>
          )}
        </div>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">Plan Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Starter, Growth, Agency Pro"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>

          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">Monthly Price (PKR)</label>
            <input
              type="number"
              required
              min={0}
              placeholder="e.g. 5000"
              value={pricePkr}
              onChange={(e) => setPricePkr(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>

          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">Monthly Click Limit</label>
            <input
              type="number"
              required
              min={1000}
              placeholder="e.g. 500000"
              value={monthlyClickQuota}
              onChange={(e) => setMonthlyClickQuota(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>

          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">
              Max Tracking Domains <span className="text-surface-variant font-normal">(blank = unlimited)</span>
            </label>
            <input
              type="number"
              min={1}
              placeholder="e.g. 5"
              value={domainLimit}
              onChange={(e) => setDomainLimit(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>

          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">
              Max Publishers <span className="text-surface-variant font-normal">(blank = unlimited)</span>
            </label>
            <input
              type="number"
              min={1}
              placeholder="e.g. 50"
              value={publisherLimit}
              onChange={(e) => setPublisherLimit(e.target.value)}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
          </div>

          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">When Click Limit is Reached</label>
            <select
              value={quotaBehavior}
              onChange={(e) => setQuotaBehavior(e.target.value as 'warn' | 'stop')}
              className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            >
              <option value="warn">Warn only (keep tracking extra clicks)</option>
              <option value="stop">Block tracking (stop clicks until upgraded)</option>
            </select>
          </div>

          <div className="md:col-span-3 flex justify-end gap-2 pt-1">
            {editingId && (
              <Button type="button" variant="secondary" onClick={resetForm}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Save plan changes' : 'Create plan'}
            </Button>
          </div>
        </form>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plans.map((p) => (
          <Card key={p.id}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-headline text-headline-md">{p.name}</h3>
              <span className="font-mono font-semibold text-primary">
                {formatPkr(p.price_minor, p.currency)}/mo
              </span>
            </div>
            <ul className="text-body-sm space-y-1.5 text-surface-variant mb-4">
              <li className="flex justify-between">
                <span>Monthly clicks</span>
                <span className="font-medium text-surface-on-surface">{p.monthly_click_quota.toLocaleString()}</span>
              </li>
              <li className="flex justify-between">
                <span>Max domains</span>
                <span className="font-medium text-surface-on-surface">{p.domain_limit ?? 'Unlimited'}</span>
              </li>
              <li className="flex justify-between">
                <span>Max publishers</span>
                <span className="font-medium text-surface-on-surface">{p.publisher_limit ?? 'Unlimited'}</span>
              </li>
              <li className="flex justify-between">
                <span>Over limit action</span>
                <span className="font-medium text-surface-on-surface">
                  {p.quota_behavior === 'stop' ? 'Block tracking' : 'Warn only'}
                </span>
              </li>
            </ul>
            <Button variant="secondary" size="sm" onClick={() => startEdit(p)}>
              Edit plan
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
}
