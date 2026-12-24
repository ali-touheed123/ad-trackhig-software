import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { useRange } from '../stores/useRange';
import {
  Badge,
  Button,
  ConfirmDialog,
  CopyField,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Icon,
  Modal,
  SearchInput,
  StatusPill,
  Tabs,
  useToast,
} from '../components/ui';

interface OfferRow {
  id: string;
  public_id: string;
  display_code: string;
  name: string;
  status: 'active' | 'paused' | 'expired' | 'capped' | 'archived' | 'draft';
  vertical: string;
  countries: string[];
  revenue_minor: number;
  payout_minor: number;
  currency: string;
  days: string[];
  timezone?: string;
  expires_at?: string | null;
  caps: { daily: number; weekly: number; monthly: number; total: number };
  networks?: { name: string } | null;
  domains?: { name: string } | null;
  metrics: {
    clicks: number;
    conversions: number;
    revenueMinor: number;
    payoutMinor: number;
    cr: number;
    epcMinor: number;
  };
}

export function OffersPage() {
  const navigate = useNavigate();
  const range = useRange();
  const { showToast } = useToast();

  const [rows, setRows] = useState<OfferRow[]>([]);
  const [tabCounts, setTabCounts] = useState({ all: 0, active: 0, expiring: 0, capped: 0, paused: 0 });
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filterOpen, setFilterOpen] = useState(false);
  const [countryFilter, setCountryFilter] = useState('');
  const [selectedOffer, setSelectedOffer] = useState<OfferRow | null>(null);
  const [selectedLinks, setSelectedLinks] = useState<{ trackingUrl: string; postbackUrl: string } | null>(null);
  const [linkPublishers, setLinkPublishers] = useState<Array<{ id: string; name: string; display_code: string }>>([]);
  const [linkPubId, setLinkPubId] = useState('');
  const [subs, setSubs] = useState({ sub1: '', sub2: '', sub3: '', sub4: '', sub5: '' });
  const [bulkConfirm, setBulkConfirm] = useState<{ ids: string[]; action: 'delete' | 'archive' } | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importResult, setImportResult] = useState<{
    totalRows: number;
    validCount: number;
    errorCount: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        tab,
        from: range.from,
        to: range.to,
      });
      if (q) params.set('q', q);
      if (countryFilter) params.set('country', countryFilter);
      const res = await apiRequest<{
        data: OfferRow[];
        tabCounts: typeof tabCounts;
        total: number;
      }>(`/offers?${params.toString()}`);
      setRows(res.data);
      setTabCounts(res.tabCounts);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load offers');
    } finally {
      setLoading(false);
    }
  }, [page, tab, q, countryFilter, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDrawer = async (row: OfferRow) => {
    setSelectedOffer(row);
    setSelectedLinks(null);
    setLinkPubId('');
    setSubs({ sub1: '', sub2: '', sub3: '', sub4: '', sub5: '' });
    try {
      const pubs = await apiRequest<{ data: Array<{ id: string; name: string; display_code: string }> }>(
        '/publishers?pageSize=50',
      );
      setLinkPublishers(pubs.data);
      const firstPubId = pubs.data[0]?.id ?? '';
      setLinkPubId(firstPubId);
      const qs = firstPubId ? `?publisherId=${encodeURIComponent(firstPubId)}` : '';
      const links = await apiRequest<{ trackingUrl: string; postbackUrl: string }>(`/offers/${row.id}/links${qs}`);
      setSelectedLinks(links);
    } catch {
      // ignore
    }
  };

  const refreshDrawerLinks = async (offerId: string, pubId: string) => {
    const qs = pubId ? `?publisherId=${encodeURIComponent(pubId)}` : '';
    const links = await apiRequest<{ trackingUrl: string; postbackUrl: string }>(`/offers/${offerId}/links${qs}`);
    setSelectedLinks(links);
  };

  const runBulk = async (
    ids: string[],
    action: 'enable' | 'pause' | 'archive' | 'delete',
    clear?: () => void,
  ) => {
    await apiRequest('/offers/bulk', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    });
    clear?.();
    await load();
    const undoAction = action === 'pause' ? 'enable' : action === 'enable' ? 'pause' : null;
    showToast({
      message: `${action} applied to ${ids.length} offer(s)`,
      tone: 'success',
      onUndo: undoAction
        ? () => {
            void runBulk(ids, undoAction);
          }
        : undefined,
    });
  };

  const toggleStatus = async (row: OfferRow) => {
    const next = row.status === 'active' ? 'paused' : 'active';
    await apiRequest(`/offers/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    await load();
    showToast({ message: `${row.display_code} set to ${next}`, tone: 'info' });
  };

  const handleImport = async (dryRun: boolean) => {
    try {
      const res = await apiRequest<{
        totalRows: number;
        validCount: number;
        errorCount: number;
        errors: Array<{ row: number; message: string }>;
      }>('/offers/import', {
        method: 'POST',
        body: JSON.stringify({ csvText, dryRun }),
      });
      setImportResult(res);
      if (!dryRun && res.validCount > 0) {
        await load();
        showToast({ message: `Imported ${res.validCount} offer(s)`, tone: 'success' });
      }
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Import failed', tone: 'error' });
    }
  };

  const columns: ColumnDef<OfferRow>[] = [
    {
      accessorKey: 'display_code',
      header: 'ID',
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => openDrawer(row.original)}
          className="font-mono text-mono-xs text-primary hover:underline"
        >
          {row.original.display_code}
        </button>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Offer',
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => openDrawer(row.original)}
          className="font-label text-label-md text-surface-on-surface hover:text-primary text-start"
        >
          {row.original.name}
        </button>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const s = row.original.status;
        const kind = s === 'active' ? 'active' : s === 'capped' ? 'pending' : s === 'expired' ? 'error' : 'paused';
        return (
          <button type="button" onClick={() => toggleStatus(row.original)} title="Toggle Active/Paused">
            <StatusPill status={kind} label={s} />
          </button>
        );
      },
    },
    {
      id: 'network',
      header: 'Network',
      cell: ({ row }) => row.original.networks?.name ?? '—',
    },
    {
      accessorKey: 'payout_minor',
      header: 'Payout',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.payout_minor, row.original.currency || 'PKR'),
    },
    {
      accessorKey: 'expires_at',
      header: 'Expires',
      cell: ({ row }) =>
        row.original.expires_at ? new Date(row.original.expires_at).toLocaleDateString() : 'Never',
    },
    {
      accessorKey: 'timezone',
      header: 'Timezone',
      cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.timezone || '—'}</span>,
    },
    {
      id: 'clicks',
      header: 'Clicks',
      meta: { align: 'end' },
      cell: ({ row }) => row.original.metrics?.clicks ?? 0,
    },
    {
      id: 'conversions',
      header: 'Conv.',
      meta: { align: 'end' },
      cell: ({ row }) => row.original.metrics?.conversions ?? 0,
    },
    {
      id: 'revenue',
      header: 'Revenue',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.metrics?.revenueMinor ?? 0, row.original.currency),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <Link
          to={`/app/offers/${row.original.id}/edit`}
          className="font-label text-label-sm text-primary hover:underline"
        >
          Edit
        </Link>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Offers</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Manage routing, caps, payouts, and tracking domains.
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            Import CSV
          </Button>
          <Button
            onClick={() => navigate('/app/offers/new')}
            leftIcon={<Icon name="add" className="text-headline-sm" />}
          >
            Create offer
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <Tabs
          value={tab}
          onChange={(t) => { setPage(1); setTab(t); }}
          items={[
            { id: 'all', label: 'All', count: tabCounts.all },
            { id: 'active', label: 'Active', count: tabCounts.active },
            { id: 'expiring', label: 'Expiring ≤7d', count: tabCounts.expiring },
            { id: 'capped', label: 'Capped', count: tabCounts.capped },
            { id: 'paused', label: 'Paused', count: tabCounts.paused },
          ]}
        />
        <div className="flex items-center gap-gutter-sm">
          <SearchInput
            value={q}
            onChange={(v) => { setPage(1); setQ(v); }}
            placeholder="Search offers…"
          />
          <Button variant="secondary" onClick={() => setFilterOpen(true)}>
            Filters
          </Button>
        </div>
      </div>

      {error ? (
        <ErrorState description={error} onRetry={load} />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          page={page}
          pageSize={25}
          total={total}
          onPageChange={setPage}
          enableSelection
          loading={loading}
          bulkActions={(selected, clear) => (
            <div className="flex items-center gap-gutter-xs">
              <Button size="sm" variant="secondary" onClick={() => runBulk(selected.map((r) => r.id), 'enable', clear)}>
                Enable
              </Button>
              <Button size="sm" variant="secondary" onClick={() => runBulk(selected.map((r) => r.id), 'pause', clear)}>
                Pause
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setBulkConfirm({ ids: selected.map((r) => r.id), action: 'delete' })}
              >
                Delete
              </Button>
            </div>
          )}
          emptyState={
            <EmptyState
              icon="local_offer"
              tone="primary"
              title="No offers match"
              description="Create your first offer or adjust your active filters."
              action={<Button onClick={() => navigate('/app/offers/new')}>Create offer</Button>}
            />
          }
        />
      )}

      {/* Side Drawer */}
      <Drawer
        open={Boolean(selectedOffer)}
        onClose={() => setSelectedOffer(null)}
        title={selectedOffer?.name ?? ''}
        subtitle={selectedOffer ? `${selectedOffer.display_code} · ${selectedOffer.vertical}` : ''}
        footer={
          selectedOffer && (
            <Button onClick={() => navigate(`/app/offers/${selectedOffer.id}/edit`)}>
              Edit offer
            </Button>
          )
        }
      >
        {selectedOffer && (
          <div className="flex flex-col gap-gutter-lg">
            <div className="flex items-center gap-gutter-sm">
              <StatusPill status={selectedOffer.status === 'active' ? 'active' : 'paused'} label={selectedOffer.status} />
              <Badge tone="neutral">{selectedOffer.countries.join(', ')}</Badge>
            </div>
            {selectedLinks && (
              <>
                <div className="flex flex-col gap-gutter-sm p-gutter-md rounded-md bg-surface-low border border-outline-variant">
                  <span className="font-label text-label-md text-surface-on-surface">Tracking Link</span>
                  <p className="font-body text-body-xs text-surface-variant">
                    Pick a publisher to get their ready-to-use link. Send traffic here to record clicks.
                  </p>
                  <select
                    value={linkPubId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLinkPubId(val);
                      void refreshDrawerLinks(selectedOffer.id, val);
                    }}
                    className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
                  >
                    <option value="">Select publisher…</option>
                    {linkPublishers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_code} — {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-5 gap-1">
                    {(['sub1', 'sub2', 'sub3', 'sub4', 'sub5'] as const).map((k) => (
                      <input
                        key={k}
                        type="text"
                        placeholder={k}
                        value={subs[k]}
                        onChange={(e) => setSubs((prev) => ({ ...prev, [k]: e.target.value }))}
                        className="rounded-sm bg-surface border border-outline-variant px-1.5 py-1 font-mono text-mono-xs"
                      />
                    ))}
                  </div>
                  <CopyField
                    label="Copy Tracking Link"
                    value={
                      selectedLinks.trackingUrl +
                      Object.entries(subs)
                        .filter(([, v]) => v.trim())
                        .map(([k, v]) => `&${k}=${encodeURIComponent(v.trim())}`)
                        .join('')
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <CopyField label="Postback URL" value={selectedLinks.postbackUrl} />
                  <p className="font-body text-body-xs text-surface-variant">
                    Give this URL to the network so it reports conversions back to you.
                  </p>
                </div>
                <div className="flex flex-wrap gap-gutter-sm">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (!linkPubId) {
                        showToast({ message: 'Select a publisher first to test a live click', tone: 'error' });
                        return;
                      }
                      const url =
                        selectedLinks.trackingUrl +
                        Object.entries(subs)
                          .filter(([, v]) => v.trim())
                          .map(([k, v]) => `&${k}=${encodeURIComponent(v.trim())}`)
                          .join('');
                      window.open(url, '_blank', 'noopener,noreferrer');
                    }}
                  >
                    Open live test click
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await apiRequest(`/offers/${selectedOffer.id}/test-click`, {
                        method: 'POST',
                        body: JSON.stringify({}),
                      });
                      showToast({ message: 'Test postback & click simulation verified', tone: 'success' });
                    }}
                  >
                    Simulate postback
                  </Button>
                </div>
              </>
            )}
            <div className="p-gutter-md rounded-md bg-surface-low border border-outline-variant text-body-sm">
              <div>Daily Cap: {selectedOffer.caps?.daily || 'Unlimited'}</div>
              <div>Schedule Days: {selectedOffer.days.join(', ')}</div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Filter Drawer */}
      <Drawer open={filterOpen} onClose={() => setFilterOpen(false)} title="Filter offers">
        <div className="flex flex-col gap-gutter-md">
          <label className="font-label text-label-md">Country code (e.g. US)</label>
          <input
            type="text"
            maxLength={2}
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value.toUpperCase())}
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
          />
          <Button onClick={() => { setPage(1); setFilterOpen(false); }}>Apply filters</Button>
        </div>
      </Drawer>

      {/* CSV Import Modal */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import offers from CSV">
        <div className="flex flex-col gap-gutter-md">
          <p className="font-body text-body-sm text-surface-variant">
            Header: <code>name,defaultUrl,vertical,countries,revenueMinor,payoutMinor,status</code>
          </p>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="name,defaultUrl,vertical,countries,revenueMinor,payoutMinor,status"
            className="w-full rounded-md bg-surface border border-outline-variant p-2 font-mono text-mono-xs"
          />
          {importResult && (
            <div className="p-gutter-sm rounded-md bg-surface-low border border-outline-variant text-body-sm">
              <div>
                Total: {importResult.totalRows} · Valid: {importResult.validCount} · Errors:{' '}
                {importResult.errorCount}
              </div>
              {importResult.errors.map((err) => (
                <div key={err.row} className="text-status-error-text font-mono text-mono-xs mt-1">
                  Row {err.row}: {err.message}
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-gutter-sm">
            <Button variant="secondary" onClick={() => handleImport(true)}>
              Preview
            </Button>
            <Button onClick={() => handleImport(false)}>Import valid rows</Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(bulkConfirm)}
        onClose={() => setBulkConfirm(null)}
        onConfirm={() => {
          if (bulkConfirm) void runBulk(bulkConfirm.ids, bulkConfirm.action);
        }}
        title="Delete selected offers?"
        description={`This will permanently delete ${bulkConfirm?.ids.length ?? 0} offer(s).`}
        confirmLabel="Delete"
        tone="danger"
      />
    </div>
  );
}
