import { useCallback, useEffect, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Modal,
  SearchInput,
  StatusPill,
  Tabs,
  useToast,
} from '../components/ui';

interface ConversionRow {
  id: string;
  click_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'reversed';
  reason_code: string;
  revenue_minor: number;
  payout_minor: number;
  currency: string;
  ctit_seconds: number;
  fraud_score: number;
  fraud_reasons: string[];
  at: string;
  offers?: { name: string; display_code: string } | null;
  publishers?: { name: string; display_code: string } | null;
}

const REASON_CODES = [
  'Approved — verified',
  'Proxy/VPN detected',
  'Duplicate IP/Lead',
  'Short CTIT',
  'Network reversal',
  'Other',
];

export function ConversionReviewPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<ConversionRow[]>([]);
  const [tabCounts, setTabCounts] = useState({
    all: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    reversed: 0,
  });
  const [statusTab, setStatusTab] = useState('pending');
  const [fraudBucket, setFraudBucket] = useState('');
  const [offerFilter, setOfferFilter] = useState('');
  const [publisherFilter, setPublisherFilter] = useState('');
  const [networkFilter, setNetworkFilter] = useState('');
  const [filterOpts, setFilterOpts] = useState<{
    offers: Array<{ id: string; name: string }>;
    publishers: Array<{ id: string; name: string }>;
    networks: Array<{ id: string; name: string }>;
  }>({ offers: [], publishers: [], networks: [] });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const [bulkModal, setBulkModal] = useState<{
    ids: string[];
    action: 'approve' | 'reject' | 'reverse';
  } | null>(null);
  const [reasonCode, setReasonCode] = useState(REASON_CODES[0]!);
  const [timelineConv, setTimelineConv] = useState<{
    conversion: ConversionRow;
    ipMatch: boolean;
    deviceMatch: boolean;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/offers?pageSize=100').catch(() => ({ data: [] })),
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/publishers?pageSize=100').catch(() => ({ data: [] })),
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/networks?pageSize=100').catch(() => ({ data: [] })),
    ]).then(([o, p, n]) => {
      setFilterOpts({ offers: o.data, publishers: p.data, networks: n.data });
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '25',
        status: statusTab,
      });
      if (fraudBucket) params.set('fraudBucket', fraudBucket);
      if (offerFilter) params.set('offerId', offerFilter);
      if (publisherFilter) params.set('publisherId', publisherFilter);
      if (networkFilter) params.set('networkId', networkFilter);
      if (q) params.set('q', q);
      const res = await apiRequest<{
        data: ConversionRow[];
        tabCounts: typeof tabCounts;
        total: number;
      }>(`/conversions?${params.toString()}`);
      setRows(res.data);
      setTabCounts(res.tabCounts);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversions');
    } finally {
      setLoading(false);
    }
  }, [page, statusTab, fraudBucket, offerFilter, publisherFilter, networkFilter, q]);

  const exportCsv = () => {
    const header = ['id', 'click_id', 'at', 'offer', 'publisher', 'status', 'payout_minor', 'revenue_minor', 'fraud_score'];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [r.id, r.click_id, r.at, r.offers?.name ?? '', r.publishers?.name ?? '', r.status, r.payout_minor, r.revenue_minor, r.fraud_score]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversions-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    void load();
  }, [load]);

  // Keyboard shortcuts: J/K move, A approve, R reject
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (rows.length === 0) return;
      if (e.key.toLowerCase() === 'j') setActiveIdx((i) => Math.min(rows.length - 1, i + 1));
      else if (e.key.toLowerCase() === 'k') setActiveIdx((i) => Math.max(0, i - 1));
      else if (e.key.toLowerCase() === 'a' && rows[activeIdx]?.status === 'pending') {
        setBulkModal({ ids: [rows[activeIdx]!.id], action: 'approve' });
      } else if (e.key.toLowerCase() === 'r' && rows[activeIdx]?.status === 'pending') {
        setBulkModal({ ids: [rows[activeIdx]!.id], action: 'reject' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, activeIdx]);

  const executeBulk = async () => {
    if (!bulkModal) return;
    try {
      await apiRequest('/conversions/bulk', {
        method: 'POST',
        body: JSON.stringify({
          ids: bulkModal.ids,
          action: bulkModal.action,
          reasonCode,
        }),
      });
      showToast({
        message: `${bulkModal.action} applied to ${bulkModal.ids.length} conversion(s)`,
        tone: 'success',
      });
      setBulkModal(null);
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Action failed', tone: 'error' });
    }
  };

  const openTimeline = async (row: ConversionRow) => {
    const res = await apiRequest<{
      conversion: ConversionRow;
      ipMatch: boolean;
      deviceMatch: boolean;
    }>(`/conversions/${row.id}/timeline`);
    setTimelineConv(res);
  };

  const columns: ColumnDef<ConversionRow>[] = [
    {
      accessorKey: 'click_id',
      header: 'Click ID',
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => openTimeline(row.original)}
          className="font-mono text-mono-xs text-primary hover:underline"
        >
          {row.original.click_id}
        </button>
      ),
    },
    {
      id: 'offer',
      header: 'Offer',
      cell: ({ row }) => row.original.offers?.name ?? '—',
    },
    {
      id: 'publisher',
      header: 'Publisher',
      cell: ({ row }) => row.original.publishers?.name ?? '—',
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const s = row.original.status;
        const kind = s === 'approved' ? 'active' : s === 'pending' ? 'pending' : 'error';
        return <StatusPill status={kind} label={s} />;
      },
    },
    {
      accessorKey: 'fraud_score',
      header: 'Fraud',
      meta: { align: 'end' },
      cell: ({ row }) => {
        const score = Math.round(row.original.fraud_score * 100);
        return (
          <Badge tone={score >= 70 ? 'amber' : score >= 30 ? 'primary' : 'teal'}>{score}</Badge>
        );
      },
    },
    {
      accessorKey: 'ctit_seconds',
      header: 'CTIT',
      meta: { align: 'end' },
      cell: ({ row }) => `${row.original.ctit_seconds}s`,
    },
    {
      accessorKey: 'payout_minor',
      header: 'Payout',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.payout_minor, row.original.currency),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <Tabs
          value={statusTab}
          onChange={(t) => {
            setPage(1);
            setStatusTab(t);
          }}
          items={[
            { id: 'all', label: 'All', count: tabCounts.all },
            { id: 'pending', label: 'Pending', count: tabCounts.pending },
            { id: 'approved', label: 'Approved', count: tabCounts.approved },
            { id: 'rejected', label: 'Rejected', count: tabCounts.rejected },
            { id: 'reversed', label: 'Reversed', count: tabCounts.reversed },
          ]}
        />

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <SearchInput value={q} onChange={setQ} placeholder="Search click or txn ID…" />
          <select
            value={offerFilter}
            onChange={(e) => { setPage(1); setOfferFilter(e.target.value); }}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[160px]"
          >
            <option value="">All offers</option>
            {filterOpts.offers.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          <select
            value={publisherFilter}
            onChange={(e) => { setPage(1); setPublisherFilter(e.target.value); }}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[150px]"
          >
            <option value="">All publishers</option>
            {filterOpts.publishers.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select
            value={networkFilter}
            onChange={(e) => { setPage(1); setNetworkFilter(e.target.value); }}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[150px]"
          >
            <option value="">All networks</option>
            {filterOpts.networks.map((n) => (
              <option key={n.id} value={n.id}>{n.name}</option>
            ))}
          </select>
          <select
            value={fraudBucket}
            onChange={(e) => setFraudBucket(e.target.value)}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
          >
            <option value="">All fraud scores</option>
            <option value="high">High (70+)</option>
            <option value="medium">Medium (30–69)</option>
            <option value="low">Low (&lt;30)</option>
          </select>
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            Export CSV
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
          bulkActions={(selected) => (
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="primary"
                onClick={() => setBulkModal({ ids: selected.map((r) => r.id), action: 'approve' })}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setBulkModal({ ids: selected.map((r) => r.id), action: 'reject' })}
              >
                Reject
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setBulkModal({ ids: selected.map((r) => r.id), action: 'reverse' })}
              >
                Reverse
              </Button>
            </div>
          )}
          emptyState={
            <EmptyState
              icon="fact_check"
              title="No conversions in this queue"
              description="Conversions appear here as postbacks arrive from upstream networks."
            />
          }
        />
      )}

      <Modal
        open={Boolean(bulkModal)}
        onClose={() => setBulkModal(null)}
        title={`Confirm ${bulkModal?.action ?? ''} (${bulkModal?.ids.length ?? 0})`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkModal(null)}>
              Cancel
            </Button>
            <Button
              variant={bulkModal?.action === 'reject' ? 'danger' : 'primary'}
              onClick={executeBulk}
            >
              Apply
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-gutter-sm">
          <label className="font-label text-label-md">Reason code</label>
          <select
            value={reasonCode}
            onChange={(e) => setReasonCode(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            {REASON_CODES.map((rc) => (
              <option key={rc} value={rc}>
                {rc}
              </option>
            ))}
          </select>
        </div>
      </Modal>

      <Drawer
        open={Boolean(timelineConv)}
        onClose={() => setTimelineConv(null)}
        title="Conversion Timeline"
        subtitle={timelineConv?.conversion.click_id}
      >
        {timelineConv && (
          <div className="flex flex-col gap-gutter-md font-body text-body-sm">
            <div>CTIT: {timelineConv.conversion.ctit_seconds}s</div>
            <div>IP Match: {timelineConv.ipMatch ? 'Yes' : 'Mismatch'}</div>
            <div>Device Match: {timelineConv.deviceMatch ? 'Yes' : 'Mismatch'}</div>
            <div>
              Payout:{' '}
              {formatMoney(
                timelineConv.conversion.payout_minor,
                timelineConv.conversion.currency,
              )}
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
