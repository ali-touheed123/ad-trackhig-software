import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { hasPermission } from '@brand-analytics/shared';
import { apiRequest, getStoredToken } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { useRange } from '../stores/useRange';
import {
  Badge,
  Button,
  CopyField,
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

interface ClickRow {
  click_id: string;
  offer_id: string;
  publisher_id: string;
  at: string;
  ip: string;
  country: string;
  device: string;
  os: string;
  browser: string;
  fraud_score: number;
  fraud_reasons: string[];
  status: 'valid' | 'blocked' | 'converted';
  destination_host: string;
}

interface PublisherActivityRow {
  id: string;
  display_code: string;
  name: string;
  company: string;
  status: string;
  last_active_at: string | null;
  online: boolean;
}

const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';

export function ClicksLogPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const canManualConvert = Boolean(user && hasPermission(user.role, 'conversions:manual_add'));
  const range = useRange();
  const [subTab, setSubTab] = useState<'clicks' | 'activity'>('clicks');
  const [rows, setRows] = useState<ClickRow[]>([]);
  const [activityRows, setActivityRows] = useState<PublisherActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [offerFilter, setOfferFilter] = useState('');
  const [publisherFilter, setPublisherFilter] = useState('');
  const [networkFilter, setNetworkFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [deviceFilter, setDeviceFilter] = useState('');
  const [filterOpts, setFilterOpts] = useState<{
    offers: Array<{ id: string; name: string }>;
    publishers: Array<{ id: string; name: string }>;
    networks: Array<{ id: string; name: string }>;
  }>({ offers: [], publishers: [], networks: [] });
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<ClickRow | null>(null);
  const [convertTarget, setConvertTarget] = useState<ClickRow | null>(null);
  const [payoutUsd, setPayoutUsd] = useState('');
  const [convertReason, setConvertReason] = useState('manual_convert');
  const [converting, setConverting] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    Promise.all([
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/offers?pageSize=100').catch(() => ({ data: [] })),
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/publishers?pageSize=100').catch(() => ({ data: [] })),
      apiRequest<{ data: Array<{ id: string; name: string }> }>('/networks?pageSize=100').catch(() => ({ data: [] })),
    ]).then(([o, p, n]) => {
      setFilterOpts({ offers: o.data, publishers: p.data, networks: n.data });
    });
  }, []);

  const loadClicks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: '50', from: range.from, to: range.to });
      if (q) params.set('clickId', q);
      if (statusFilter) params.set('status', statusFilter);
      if (offerFilter) params.set('offerId', offerFilter);
      if (publisherFilter) params.set('publisherId', publisherFilter);
      if (networkFilter) params.set('networkId', networkFilter);
      if (countryFilter) params.set('country', countryFilter);
      if (deviceFilter) params.set('device', deviceFilter);
      const res = await apiRequest<{ data: ClickRow[] }>(`/clicks?${params.toString()}`);
      setRows(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load clicks');
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter, offerFilter, publisherFilter, networkFilter, countryFilter, deviceFilter, range.from, range.to]);

  const exportClicksCsv = () => {
    const header = ['click_id', 'at', 'offer_id', 'publisher_id', 'ip', 'country', 'device', 'os', 'browser', 'fraud_score', 'status'];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [r.click_id, r.at, r.offer_id, r.publisher_id, r.ip, r.country, r.device, r.os, r.browser, r.fraud_score, r.status]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clicks-${range.from}-${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadActivity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: PublisherActivityRow[] }>('/traffic/publisher-activity');
      setActivityRows(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'clicks') void loadClicks();
    else void loadActivity();
  }, [subTab, loadClicks, loadActivity]);

  useEffect(() => {
    if (!streaming || subTab !== 'clicks') return;
    const token = getStoredToken();
    let es: EventSource | null = null;
    let pollTimer: number | null = null;

    const startPollingFallback = () => {
      if (pollTimer) return;
      pollTimer = window.setInterval(() => {
        if (!pausedRef.current) void loadClicks();
      }, 5000);
    };

    try {
      es = new EventSource(`${API_BASE}/clicks/stream?token=${encodeURIComponent(token ?? '')}`, {
        withCredentials: true,
      });
      es.addEventListener('clicks', (ev) => {
        if (pausedRef.current) return;
        const parsed = JSON.parse((ev as MessageEvent).data) as { items?: ClickRow[] };
        if (parsed.items?.length) {
          setRows((prev) => [...parsed.items!, ...prev].slice(0, 200));
        }
      });
      es.onerror = () => {
        es?.close();
        startPollingFallback();
      };
    } catch {
      startPollingFallback();
    }

    return () => {
      es?.close();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [streaming, subTab, loadClicks]);

  const openConvert = (row: ClickRow) => {
    setConvertTarget(row);
    setPayoutUsd('');
    setConvertReason('manual_convert');
  };

  const handleManualConvert = async (e: FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setConverting(true);
    try {
      const payload: Record<string, unknown> = {
        reasonCode: convertReason.trim() || 'manual_convert',
      };
      if (payoutUsd.trim() !== '') {
        payload.payoutMinor = Math.max(0, Math.round(Number(payoutUsd) * 100));
      }
      await apiRequest(`/clicks/${encodeURIComponent(convertTarget.click_id)}/convert`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast({ message: `Converted ${convertTarget.click_id}`, tone: 'success' });
      setConvertTarget(null);
      setSelected(null);
      await loadClicks();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Manual conversion failed',
        tone: 'error',
      });
    } finally {
      setConverting(false);
    }
  };

  const clickCols: ColumnDef<ClickRow>[] = [
    {
      accessorKey: 'click_id',
      header: 'Click ID',
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => setSelected(row.original)}
          className="font-mono text-mono-xs text-primary hover:underline"
        >
          {row.original.click_id}
        </button>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <StatusPill
          status={row.original.status === 'blocked' ? 'error' : row.original.status === 'converted' ? 'info' : 'active'}
          label={row.original.status}
        />
      ),
    },
    { accessorKey: 'country', header: 'Geo' },
    { accessorKey: 'device', header: 'Device' },
    {
      accessorKey: 'ip',
      header: 'IP',
      cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.ip}</span>,
    },
    {
      accessorKey: 'fraud_score',
      header: 'Fraud',
      meta: { align: 'end' },
      cell: ({ row }) => `${Math.round(row.original.fraud_score * 100)}`,
    },
    {
      accessorKey: 'at',
      header: 'Time',
      cell: ({ row }) => new Date(row.original.at).toLocaleTimeString(),
    },
    ...(canManualConvert
      ? [
          {
            id: 'actions',
            header: '',
            cell: ({ row }: { row: { original: ClickRow } }) =>
              row.original.status !== 'blocked' ? (
                <div className="flex justify-end">
                  <Button size="sm" variant="secondary" onClick={() => openConvert(row.original)}>
                    Convert
                  </Button>
                </div>
              ) : null,
          } satisfies ColumnDef<ClickRow>,
        ]
      : []),
  ];

  const activityCols: ColumnDef<PublisherActivityRow>[] = [
    {
      accessorKey: 'display_code',
      header: 'Code',
      cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.display_code}</span>,
    },
    { accessorKey: 'name', header: 'Publisher' },
    { accessorKey: 'company', header: 'Company' },
    {
      accessorKey: 'online',
      header: 'Presence',
      cell: ({ row }) => (
        <StatusPill
          status={row.original.online ? 'active' : 'paused'}
          label={row.original.online ? 'Online' : 'Offline'}
        />
      ),
    },
    {
      accessorKey: 'last_active_at',
      header: 'Last Active',
      cell: ({ row }) =>
        row.original.last_active_at
          ? new Date(row.original.last_active_at).toLocaleString()
          : 'Never',
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <Tabs
          value={subTab}
          onChange={(v) => setSubTab(v as 'clicks' | 'activity')}
          items={[
            { id: 'clicks', label: 'Clicks log' },
            { id: 'activity', label: 'Publisher activity' },
          ]}
        />

        {subTab === 'clicks' && (
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <SearchInput value={q} onChange={setQ} placeholder="Filter by click ID…" />
            <select
              value={offerFilter}
              onChange={(e) => setOfferFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[160px]"
            >
              <option value="">All offers</option>
              {filterOpts.offers.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
            <select
              value={publisherFilter}
              onChange={(e) => setPublisherFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[150px]"
            >
              <option value="">All publishers</option>
              {filterOpts.publishers.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <select
              value={networkFilter}
              onChange={(e) => setNetworkFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm max-w-[150px]"
            >
              <option value="">All networks</option>
              {filterOpts.networks.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
            >
              <option value="">All countries</option>
              <option value="US">US</option>
              <option value="CA">CA</option>
              <option value="GB">GB</option>
              <option value="AU">AU</option>
              <option value="PK">PK</option>
            </select>
            <select
              value={deviceFilter}
              onChange={(e) => setDeviceFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
            >
              <option value="">All devices</option>
              <option value="pc">Desktop</option>
              <option value="android">Android</option>
              <option value="ios">iOS</option>
              <option value="tablet">Tablet</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
            >
              <option value="">All statuses</option>
              <option value="valid">Valid</option>
              <option value="blocked">Blocked</option>
              <option value="converted">Converted</option>
            </select>
            <Button size="sm" variant="secondary" onClick={exportClicksCsv}>
              Export CSV
            </Button>
            <Button
              size="sm"
              variant={streaming ? 'primary' : 'secondary'}
              onClick={() => {
                setStreaming((v) => !v);
                setPaused(false);
              }}
            >
              {streaming ? 'Live SSE ON' : 'Stream live'}
            </Button>
            {streaming && (
              <Button size="sm" variant="secondary" onClick={() => setPaused((v) => !v)}>
                {paused ? 'Resume' : 'Pause'}
              </Button>
            )}
          </div>
        )}
      </div>

      {error ? (
        <ErrorState description={error} onRetry={loadClicks} />
      ) : subTab === 'clicks' ? (
        <DataTable
          data={rows}
          columns={clickCols}
          page={1}
          pageSize={50}
          total={rows.length}
          onPageChange={() => undefined}
          loading={loading}
          emptyState={
            <EmptyState
              icon="ads_click"
              title="No clicks recorded"
              description="Send traffic to a tracking link or run `npm run simulate` to see clicks arrive."
            />
          }
        />
      ) : (
        <DataTable
          data={activityRows}
          columns={activityCols}
          page={1}
          pageSize={50}
          total={activityRows.length}
          onPageChange={() => undefined}
          loading={loading}
        />
      )}

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.click_id ?? ''}
        subtitle={selected ? `${selected.country} · ${selected.device} · ${selected.os}` : ''}
      >
        {selected && (
          <div className="flex flex-col gap-gutter-md">
            <CopyField label="Click ID" value={selected.click_id} />
            <div className="p-gutter-md rounded-md bg-surface-low border border-outline-variant text-body-sm flex flex-col gap-1">
              <div>Destination host: {selected.destination_host || '—'}</div>
              <div>Fraud score: {Math.round(selected.fraud_score * 100)} / 100</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {selected.fraud_reasons?.length ? (
                  selected.fraud_reasons.map((r) => (
                    <Badge key={r} tone="amber">
                      {r}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="teal">No fraud flags</Badge>
                )}
              </div>
            </div>
            {canManualConvert && selected.status !== 'blocked' && (
              <Button onClick={() => openConvert(selected)}>Convert to conversion</Button>
            )}
          </div>
        )}
      </Drawer>

      <Modal
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title="Convert click to conversion"
        description={convertTarget ? `Click ID: ${convertTarget.click_id}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConvertTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" form="manual-convert-form" loading={converting}>
              Approve & create conversion
            </Button>
          </>
        }
      >
        <form id="manual-convert-form" onSubmit={handleManualConvert} className="flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <label className="font-label text-label-md text-surface-on-surface">
              Payout override (USD, optional)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={payoutUsd}
              onChange={(e) => setPayoutUsd(e.target.value)}
              placeholder="Leave blank to use offer / publisher default"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
            />
          </div>
          <div className="flex flex-col gap-gutter-xs">
            <label className="font-label text-label-md text-surface-on-surface">Reason code</label>
            <input
              type="text"
              maxLength={120}
              value={convertReason}
              onChange={(e) => setConvertReason(e.target.value)}
              placeholder="manual_convert"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
