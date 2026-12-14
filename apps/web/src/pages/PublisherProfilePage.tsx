import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest, setStoredAuth } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { Button, Card, ErrorState, KpiCard, StatusPill, Tabs, useToast } from '../components/ui';

interface ProfileData {
  publisher: {
    id: string;
    display_code: string;
    name: string;
    company: string;
    email: string;
    status: string;
    notes: string;
  };
  balanceMinor: number;
  stats7d: { clicks: number; conversions: number; cr: number };
  subPublishers: Array<{ id: string; display_code: string; name: string; email: string; status: string }>;
  payoutRates: Array<{
    offer_id: string;
    payout_override_minor: number | null;
    offers: { id: string; display_code: string; name: string; payout_minor: number; revenue_minor: number; currency: string };
  }>;
  recentConversions: Array<{ id: string; click_id: string; status: string; payout_minor: number; currency: string; at: string }>;
}

export function PublisherProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<ProfileData | null>(null);
  const [tab, setTab] = useState<'rates' | 'subs' | 'activity' | 'notes'>('rates');
  const [notes, setNotes] = useState('');
  const [overrideOfferId, setOverrideOfferId] = useState('');
  const [overrideMinor, setOverrideMinor] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<ProfileData>(`/publishers/${id}`);
      setData(res);
      setNotes(res.publisher.notes ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState description={error} onRetry={load} />;
  if (!data) return <div className="font-body text-body-sm text-surface-variant">Loading profile…</div>;

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <span className="font-mono text-mono-xs text-surface-variant">{data.publisher.display_code}</span>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">{data.publisher.name}</h1>
          <p className="font-body text-body-sm text-surface-variant">
            {data.publisher.company} · {data.publisher.email}
          </p>
        </div>
        <Button
          onClick={async () => {
            const res = await apiRequest<{ accessToken: string }>(`/publishers/${data.publisher.id}/login-as`, {
              method: 'POST',
              body: JSON.stringify({}),
            });
            setStoredAuth(res.accessToken, null);
            await refreshMe();
            navigate('/partner');
          }}
        >
          Log in as publisher
        </Button>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-md">
        <KpiCard label="7d Clicks" value={data.stats7d.clicks.toLocaleString()} accent="blue" icon="ads_click" />
        <KpiCard label="7d Conversions" value={data.stats7d.conversions.toLocaleString()} accent="teal" icon="check_circle" />
        <KpiCard label="7d CR" value={`${data.stats7d.cr.toFixed(2)}%`} accent="violet" icon="percent" />
        <KpiCard label="Ledger Balance" value={formatMoney(data.balanceMinor, 'USD')} accent="primary" icon="account_balance_wallet" />
      </section>

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          { id: 'rates', label: 'Payout rates', count: data.payoutRates.length },
          { id: 'subs', label: 'Sub-publishers', count: data.subPublishers.length },
          { id: 'activity', label: 'Activity', count: data.recentConversions.length },
          { id: 'notes', label: 'Notes' },
        ]}
      />

      {tab === 'rates' && (
        <Card title="Per-Offer Payout Overrides">
          <div className="flex flex-wrap items-center gap-2 mb-gutter-md">
            <input
              type="text"
              placeholder="Offer UUID"
              value={overrideOfferId}
              onChange={(e) => setOverrideOfferId(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
            />
            <input
              type="number"
              placeholder="Override minor (e.g. 2800)"
              value={overrideMinor}
              onChange={(e) => setOverrideMinor(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
            />
            <Button
              size="sm"
              onClick={async () => {
                await apiRequest(`/publishers/${data.publisher.id}/payout-rates`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    rates: [
                      {
                        offerId: overrideOfferId,
                        payoutOverrideMinor: overrideMinor === '' ? null : Number(overrideMinor),
                      },
                    ],
                  }),
                });
                setOverrideOfferId('');
                setOverrideMinor('');
                await load();
                showToast({ message: 'Payout override saved', tone: 'success' });
              }}
            >
              Save override
            </Button>
          </div>
          <div className="divide-y divide-outline-variant text-body-sm">
            {data.payoutRates.map((r) => (
              <div key={r.offer_id} className="py-2 flex items-center justify-between gap-2">
                <span>
                  <span className="font-mono text-mono-xs me-2">{r.offers?.display_code}</span>
                  {r.offers?.name}
                </span>
                <span className="font-mono text-mono-xs tabular-nums">
                  Default: {formatMoney(r.offers?.payout_minor ?? 0, r.offers?.currency ?? 'USD')} · Custom:{' '}
                  {r.payout_override_minor !== null
                    ? formatMoney(r.payout_override_minor, r.offers?.currency ?? 'USD')
                    : '—'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'subs' && (
        <Card title="Sub-publishers">
          <div className="divide-y divide-outline-variant text-body-sm">
            {data.subPublishers.length === 0 ? (
              <p className="text-surface-variant">No sub-publishers.</p>
            ) : (
              data.subPublishers.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between">
                  <span>
                    {s.display_code} — {s.name} ({s.email})
                  </span>
                  <StatusPill status={s.status === 'active' ? 'active' : 'paused'} label={s.status} />
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {tab === 'activity' && (
        <Card title="Recent Conversions">
          <div className="divide-y divide-outline-variant text-body-sm">
            {data.recentConversions.map((c) => (
              <div key={c.id} className="py-2 flex items-center justify-between">
                <span className="font-mono text-mono-xs">{c.click_id}</span>
                <span className="font-mono text-mono-xs">
                  {c.status} · {formatMoney(c.payout_minor, c.currency)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'notes' && (
        <Card title="Notes">
          <textarea
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-md bg-surface border border-outline-variant p-2 font-body text-body-sm mb-gutter-md"
          />
          <Button
            onClick={async () => {
              await apiRequest(`/publishers/${data.publisher.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ notes }),
              });
              showToast({ message: 'Notes saved', tone: 'success' });
            }}
          >
            Save notes
          </Button>
        </Card>
      )}
    </div>
  );
}
