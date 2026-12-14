import { useCallback, useEffect, useState } from 'react';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import {
  Badge,
  Button,
  Card,
  CopyField,
  Drawer,
  EmptyState,
  ErrorState,
  SearchInput,
  StatusPill,
  useToast,
} from '../components/ui';

interface PartnerOffer {
  id: string;
  publicId: string;
  displayCode: string;
  name: string;
  vertical: string;
  countries: string[];
  devices: string[];
  payoutMinor: number;
  currency: string;
  description: string;
  accessStatus: 'approved' | 'requested' | 'approval_required';
  trackingHost: string;
}

export function PartnerOffersPage() {
  const { showToast } = useToast();
  const [offers, setOffers] = useState<PartnerOffer[]>([]);
  const [pubPublicId, setPubPublicId] = useState('');
  const [q, setQ] = useState('');
  const [access, setAccess] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [linkOffer, setLinkOffer] = useState<PartnerOffer | null>(null);
  const [subs, setSubs] = useState({ sub1: '', sub2: '', sub3: '', sub4: '', sub5: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (access) params.set('access', access);
      const res = await apiRequest<{ data: PartnerOffer[]; publisherPublicId: string }>(
        `/partner/offers?${params.toString()}`,
      );
      setOffers(res.data);
      setPubPublicId(res.publisherPublicId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load offers');
    } finally {
      setLoading(false);
    }
  }, [q, access]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRequestAccess = async (id: string) => {
    try {
      await apiRequest(`/partner/offers/${id}/request-access`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      showToast({ message: 'Access requested', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Request failed', tone: 'error' });
    }
  };

  const builtUrl = linkOffer
    ? `https://${linkOffer.trackingHost}/go-go?o=${linkOffer.publicId}&p=${pubPublicId}` +
      Object.entries(subs)
        .filter(([, v]) => v.trim())
        .map(([k, v]) => `&${k}=${encodeURIComponent(v.trim())}`)
        .join('')
    : '';

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Offers Catalogue</h1>
        <p className="font-body text-body-sm text-surface-variant">
          Browse available campaigns, generate tracking links, or request access.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-gutter-sm">
        <SearchInput value={q} onChange={setQ} placeholder="Search offers…" />
        <select
          value={access}
          onChange={(e) => setAccess(e.target.value)}
          className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
        >
          <option value="">All access</option>
          <option value="approved">Approved</option>
          <option value="approval_required">Requires approval</option>
        </select>
      </div>

      {error ? (
        <ErrorState description={error} onRetry={load} />
      ) : loading ? (
        <div className="font-body text-body-sm text-surface-variant">Loading offers…</div>
      ) : offers.length === 0 ? (
        <EmptyState icon="local_offer" title="No offers found" description="Try clearing your search filters." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
          {offers.map((o) => (
            <Card key={o.id} title={o.name} subtitle={`${o.displayCode} · ${o.vertical}`}>
              <div className="flex flex-col gap-gutter-md">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="primary">{formatMoney(o.payoutMinor, o.currency)}</Badge>
                  <Badge tone="neutral">{o.countries.join(', ')}</Badge>
                  <StatusPill
                    status={o.accessStatus === 'approved' ? 'active' : 'pending'}
                    label={o.accessStatus.replace('_', ' ')}
                  />
                </div>
                {o.description && (
                  <p className="font-body text-body-sm text-surface-variant line-clamp-2">{o.description}</p>
                )}
                {o.accessStatus === 'approved' ? (
                  <Button size="sm" onClick={() => setLinkOffer(o)}>
                    Get link
                  </Button>
                ) : o.accessStatus === 'requested' ? (
                  <Button size="sm" variant="secondary" disabled>
                    Access requested
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => handleRequestAccess(o.id)}>
                    Request access
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Drawer
        open={Boolean(linkOffer)}
        onClose={() => setLinkOffer(null)}
        title={linkOffer?.name ?? 'Link Builder'}
        subtitle={linkOffer?.displayCode}
      >
        <div className="flex flex-col gap-gutter-md">
          <div className="grid grid-cols-2 gap-gutter-sm">
            {(['sub1', 'sub2', 'sub3', 'sub4', 'sub5'] as const).map((k) => (
              <input
                key={k}
                type="text"
                placeholder={k}
                value={subs[k]}
                onChange={(e) => setSubs((prev) => ({ ...prev, [k]: e.target.value }))}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1 font-mono text-mono-xs"
              />
            ))}
          </div>
          <CopyField label="Final Tracking URL" value={builtUrl} />
        </div>
      </Drawer>
    </div>
  );
}
