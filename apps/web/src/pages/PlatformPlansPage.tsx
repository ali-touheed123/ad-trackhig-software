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

export function PlatformPlansPage() {
  const { showToast } = useToast();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [name, setName] = useState('');
  const [priceMinor, setPriceMinor] = useState(19900);
  const [monthlyClickQuota, setMonthlyClickQuota] = useState(500000);
  const [domainLimit, setDomainLimit] = useState(5);
  const [publisherLimit, setPublisherLimit] = useState(50);
  const [quotaBehavior, setQuotaBehavior] = useState<'warn' | 'stop'>('warn');

  const load = async () => {
    const res = await apiRequest<{ data: PlanRow[] }>('/platform/plans');
    setPlans(res.data);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/platform/plans', {
        method: 'POST',
        body: JSON.stringify({
          name,
          priceMinor: Number(priceMinor),
          monthlyClickQuota: Number(monthlyClickQuota),
          domainLimit: Number(domainLimit),
          publisherLimit: Number(publisherLimit),
          quotaBehavior,
        }),
      });
      setName('');
      showToast({ message: 'Plan created', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to create plan', tone: 'error' });
    }
  };

  const toggleBehavior = async (p: PlanRow) => {
    await apiRequest(`/platform/plans/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ quotaBehavior: p.quota_behavior === 'stop' ? 'warn' : 'stop' }),
    });
    await load();
  };

  const editPrice = async (p: PlanRow) => {
    const currentMajor = Math.round(p.price_minor / 100);
    const input = window.prompt(`New monthly price for "${p.name}" (${p.currency || 'PKR'}):`, String(currentMajor));
    if (input === null) return;
    const parsed = Number(input);
    if (!Number.isFinite(parsed) || parsed < 0) {
      showToast({ message: 'Enter a valid non-negative price', tone: 'error' });
      return;
    }
    await apiRequest(`/platform/plans/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ priceMinor: Math.round(parsed * 100), currency: p.currency || 'PKR' }),
    });
    showToast({ message: 'Plan price updated', tone: 'success' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Plans & Quotas</h1>
        <p className="text-body-sm text-surface-variant">
          Configure pricing tiers, domain/publisher limits, and tracker click quota enforcement.
        </p>
      </div>

      <Card>
        <h2 className="font-headline text-headline-md mb-3">Create Plan</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Plan name (e.g. Scale)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            required
            value={priceMinor}
            onChange={(e) => setPriceMinor(Number(e.target.value))}
            placeholder="Price in paisa (e.g. 500000 = PKR 5,000)"
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            required
            value={monthlyClickQuota}
            onChange={(e) => setMonthlyClickQuota(Number(e.target.value))}
            placeholder="Monthly clicks"
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            value={domainLimit}
            onChange={(e) => setDomainLimit(Number(e.target.value))}
            placeholder="Domain limit"
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <input
            type="number"
            value={publisherLimit}
            onChange={(e) => setPublisherLimit(Number(e.target.value))}
            placeholder="Publisher limit"
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <select
            value={quotaBehavior}
            onChange={(e) => setQuotaBehavior(e.target.value as 'warn' | 'stop')}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          >
            <option value="warn">Soft-warn at quota</option>
            <option value="stop">Hard-stop tracker at quota</option>
          </select>
          <Button type="submit">Create plan</Button>
        </form>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plans.map((p) => (
          <Card key={p.id}>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-headline text-headline-md">{p.name}</h3>
              <span className="font-mono font-semibold">
                {new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency || 'PKR' }).format(p.price_minor / 100)}/mo
              </span>
            </div>
            <ul className="text-body-sm space-y-1 text-surface-variant mb-4">
              <li>Clicks/mo: {p.monthly_click_quota.toLocaleString()}</li>
              <li>Domains: {p.domain_limit ?? 'Unlimited'}</li>
              <li>Publishers: {p.publisher_limit ?? 'Unlimited'}</li>
              <li>AI Assistant: {p.ai_assistant}</li>
              <li>Quota mode: {p.quota_behavior}</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void editPrice(p)}>
                Edit price
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void toggleBehavior(p)}>
                Switch to {p.quota_behavior === 'stop' ? 'soft-warn' : 'hard-stop'}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
