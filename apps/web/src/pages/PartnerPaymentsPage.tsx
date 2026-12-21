import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { Button, Card, ErrorState, KpiCard, StatusPill, useToast } from '../components/ui';

interface PartnerBalanceResponse {
  availableMinor: number;
  pendingReviewMinor: number;
  totalPaidMinor: number;
  minPayoutMinor: number;
  payoutCycle: string;
  payoutMethod: { type: string; accountHolder: string; bankName?: string; masked: string } | null;
  history: Array<{
    id: string;
    amount_minor: number;
    currency: string;
    method: string;
    status: string;
    tid?: string;
    receiver_bank_name?: string;
    created_at: string;
  }>;
}

export function PartnerPaymentsPage() {
  const { showToast } = useToast();
  const [data, setData] = useState<PartnerBalanceResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<'ach' | 'wire' | 'paypal' | 'usdt_trc20'>('ach');
  const [accountHolder, setAccountHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [destination, setDestination] = useState('');
  const [routingOrSwift, setRoutingOrSwift] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<PartnerBalanceResponse>('/partner/balance');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load balance');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveMethod = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/partner/payout-method', {
        method: 'PUT',
        body: JSON.stringify({ type, accountHolder, bankName, destination, routingOrSwift }),
      });
      setDestination('');
      showToast({ message: 'Payout method saved & encrypted', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Save failed', tone: 'error' });
    }
  };

  const handleRequestPayout = async () => {
    try {
      await apiRequest('/partner/payout-requests', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast({ message: 'Payout requested', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Request failed', tone: 'error' });
    }
  };

  if (error) return <ErrorState description={error} onRetry={load} />;
  if (!data) return <div className="font-body text-body-sm text-surface-variant">Loading payments…</div>;

  const canRequest = Boolean(data.payoutMethod) && data.availableMinor >= data.minPayoutMinor;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Payments</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Minimum payout: {formatMoney(data.minPayoutMinor, 'PKR')} · Cycle: {data.payoutCycle}
          </p>
        </div>
        <Button disabled={!canRequest} onClick={handleRequestPayout}>
          Request payout
        </Button>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
        <KpiCard variant="hero" label="Available" value={formatMoney(data.availableMinor, 'PKR')} icon="account_balance_wallet" />
        <KpiCard label="Pending review" value={formatMoney(data.pendingReviewMinor, 'PKR')} accent="amber" icon="hourglass_top" />
        <KpiCard label="Total paid" value={formatMoney(data.totalPaidMinor, 'PKR')} accent="teal" icon="check_circle" />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl">
        <Card
          title="Payout Method"
          subtitle={
            data.payoutMethod
              ? `Active: ${data.payoutMethod.type.toUpperCase()} (${data.payoutMethod.masked})`
              : 'No payout method configured'
          }
        >
          <form onSubmit={handleSaveMethod} className="flex flex-col gap-gutter-md">
            <select
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
            >
              <option value="ach">ACH Bank Transfer</option>
              <option value="wire">Wire Transfer</option>
              <option value="paypal">PayPal</option>
              <option value="usdt_trc20">USDT (TRC-20)</option>
            </select>
            <input
              type="text"
              required
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="Account holder / Legal name"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
            {(type === 'ach' || type === 'wire') && (
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Bank name (e.g. Meezan Bank, HBL)"
                className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
              />
            )}
            <input
              type="text"
              required
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder={type === 'paypal' ? 'PayPal email' : 'Account number / TRC-20 wallet'}
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
            />
            {(type === 'ach' || type === 'wire') && (
              <input
                type="text"
                value={routingOrSwift}
                onChange={(e) => setRoutingOrSwift(e.target.value)}
                placeholder="Routing / SWIFT code"
                className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
              />
            )}
            <Button type="submit">Save payout method</Button>
          </form>
        </Card>

        <Card title="Payout History">
          <div className="divide-y divide-outline-variant text-body-sm">
            {data.history.length === 0 ? (
              <p className="text-surface-variant">No payout requests yet.</p>
            ) : (
              data.history.map((h) => (
                <div key={h.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-mono-xs">
                    {new Date(h.created_at).toLocaleDateString()} · {h.method.toUpperCase()}
                    {h.receiver_bank_name ? ` · ${h.receiver_bank_name}` : ''}
                    {h.tid ? ` · TID: ${h.tid}` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-mono-xs tabular-nums">
                      {formatMoney(h.amount_minor, h.currency)}
                    </span>
                    <StatusPill
                      status={h.status === 'paid' || h.status === 'approved' ? 'active' : h.status === 'rejected' ? 'error' : 'pending'}
                      label={h.status}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
