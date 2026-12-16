import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { PAYOUT_TYPES } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import {
  Badge,
  Button,
  CopyField,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Icon,
  SearchInput,
  StatusPill,
  useToast,
} from '../components/ui';

interface NetworkRow {
  id: string;
  display_code: string;
  name: string;
  software_type: string;
  custom_tracking_param?: string | null;
  custom_postback_url?: string | null;
  allow_duplicate_conversions: boolean;
  payout_type: 'CPA' | 'CPL' | 'RevShare';
  default_currency: string;
  hold_days: number;
  status: 'active' | 'paused';
  last_conversion_at: string | null;
  conversionCount: number;
  offerCount: number;
  postbackHealth: 'green' | 'amber' | 'red';
}

interface PostbackTemplate {
  id: string;
  software_type: string;
  url_pattern: string;
}

export function NetworksPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<NetworkRow[]>([]);
  const [templates, setTemplates] = useState<PostbackTemplate[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<NetworkRow | null>(null);
  const [name, setName] = useState('');
  const [softwareType, setSoftwareType] = useState('Custom');
  const [softwareSearch, setSoftwareSearch] = useState('');
  const [customTrackingParam, setCustomTrackingParam] = useState('');
  const [customPostbackUrl, setCustomPostbackUrl] = useState('');
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [payoutType, setPayoutType] = useState<'CPA' | 'CPL' | 'RevShare'>('CPA');
  const [currency, setCurrency] = useState('USD');
  const [holdDays, setHoldDays] = useState(14);
  const [samplePostback, setSamplePostback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (q) params.set('q', q);
      const [netRes, tplRes] = await Promise.all([
        apiRequest<{ data: NetworkRow[]; total: number }>(`/networks?${params.toString()}`),
        apiRequest<{ data: PostbackTemplate[] }>('/postback-templates'),
      ]);
      setRows(netRes.data);
      setTotal(netRes.total);
      setTemplates(tplRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load networks');
    } finally {
      setLoading(false);
    }
  }, [page, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSoftwareType('Custom');
    setSoftwareSearch('');
    setCustomTrackingParam('');
    setCustomPostbackUrl('');
    setAllowDuplicates(false);
    setPayoutType('CPA');
    setCurrency('USD');
    setHoldDays(14);
    setSamplePostback(null);
    setDrawerOpen(true);
  };

  const openEdit = (row: NetworkRow) => {
    setEditing(row);
    setName(row.name);
    setSoftwareType(row.software_type);
    setSoftwareSearch('');
    setCustomTrackingParam(row.custom_tracking_param ?? '');
    setCustomPostbackUrl(row.custom_postback_url ?? '');
    setAllowDuplicates(row.allow_duplicate_conversions);
    setPayoutType(row.payout_type);
    setCurrency(row.default_currency);
    setHoldDays(row.hold_days);
    setSamplePostback(null);
    setDrawerOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        softwareType,
        customTrackingParam: customTrackingParam.trim() || '',
        customPostbackUrl: customPostbackUrl.trim() || '',
        allowDuplicateConversions: allowDuplicates,
        payoutType,
        defaultCurrency: currency,
        holdDays: Number(holdDays),
      };
      if (editing) {
        await apiRequest(`/networks/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast({ message: 'Network updated', tone: 'success' });
      } else {
        await apiRequest('/networks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast({ message: 'Network created', tone: 'success' });
      }
      setDrawerOpen(false);
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Save failed',
        tone: 'error',
      });
    }
  };

  const handleTestPostback = async (id: string) => {
    const res = await apiRequest<{ sampleUrl: string }>(`/networks/${id}/test-postback`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setSamplePostback(res.sampleUrl);
    showToast({ message: 'Postback template verified', tone: 'info' });
  };

  const columns: ColumnDef<NetworkRow>[] = [
    {
      accessorKey: 'display_code',
      header: 'Code',
      cell: ({ row }) => (
        <span className="font-mono text-mono-xs text-surface-variant">
          {row.original.display_code}
        </span>
      ),
    },
    { accessorKey: 'name', header: 'Network' },
    {
      accessorKey: 'software_type',
      header: 'Software',
      cell: ({ row }) => <Badge tone="primary">{row.original.software_type}</Badge>,
    },
    { accessorKey: 'payout_type', header: 'Payout' },
    {
      accessorKey: 'conversionCount',
      header: 'Conversions',
      meta: { align: 'end' },
    },
    {
      accessorKey: 'last_conversion_at',
      header: 'Last Conversion',
      cell: ({ row }) =>
        row.original.last_conversion_at
          ? new Date(row.original.last_conversion_at).toLocaleString()
          : 'Never',
    },
    {
      accessorKey: 'postbackHealth',
      header: 'Postback Health',
      cell: ({ row }) => {
        const h = row.original.postbackHealth;
        const status = h === 'green' ? 'active' : h === 'amber' ? 'pending' : 'error';
        const label = h === 'green' ? 'Healthy' : h === 'amber' ? 'Quiet' : 'Stale';
        return <StatusPill status={status} label={label} />;
      },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusPill status={row.original.status} />,
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => openEdit(row.original)}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => handleTestPostback(row.original.id)}
          >
            Test
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Networks</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Upstream advertisers, postback templates, and conversion health.
          </p>
        </div>
        <Button onClick={openCreate} leftIcon={<Icon name="add" className="text-headline-sm" />}>
          Add network
        </Button>
      </div>

      <div className="max-w-sm">
        <SearchInput value={q} onChange={(v) => { setPage(1); setQ(v); }} placeholder="Search networks…" />
      </div>

      {samplePostback && <CopyField label="Verified Postback URL Pattern" value={samplePostback} />}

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
          loading={loading}
          emptyState={
            <EmptyState
              icon="hub"
              tone="primary"
              title="No networks yet"
              description="Add your first upstream advertiser network to configure postback macros."
              action={<Button onClick={openCreate}>Add network</Button>}
            />
          }
        />
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add network'}
        subtitle="Configure advertiser software, postback rules, and hold days."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="network-form">
              {editing ? 'Save changes' : 'Create network'}
            </Button>
          </>
        }
      >
        <form id="network-form" onSubmit={handleSubmit} className="flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-xs">
            <label className="font-label text-label-md text-surface-on-surface">Network name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Everflow Direct"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <label className="font-label text-label-md text-surface-on-surface">
              Software type ({templates.length})
            </label>
            <input
              type="text"
              value={softwareSearch}
              onChange={(e) => setSoftwareSearch(e.target.value)}
              placeholder="Search 100+ software templates…"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
            <select
              value={softwareType}
              onChange={(e) => setSoftwareType(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            >
              {templates
                .filter(
                  (t) =>
                    !softwareSearch.trim() ||
                    t.software_type.toLowerCase().includes(softwareSearch.trim().toLowerCase()) ||
                    t.software_type === softwareType,
                )
                .map((t) => (
                  <option key={t.id} value={t.software_type}>
                    {t.software_type}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-col gap-gutter-md p-gutter-md rounded-md bg-surface-low border border-outline-variant">
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-surface-on-surface">
                Custom Click ID Macro (optional)
              </label>
              <input
                type="text"
                value={customTrackingParam}
                onChange={(e) => setCustomTrackingParam(e.target.value)}
                placeholder="e.g. sub1 or {aff_click_id}"
                className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-surface-on-surface">
                Custom Postback URL Override (optional)
              </label>
              <input
                type="text"
                value={customPostbackUrl}
                onChange={(e) => setCustomPostbackUrl(e.target.value)}
                placeholder="https://{domain}/postback?c={sub1}&payout={payout}&txn={tid}"
                className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
              />
            </div>
          </div>

          <label className="flex items-start gap-gutter-sm p-gutter-md rounded-md bg-surface-low border border-outline-variant cursor-pointer">
            <input
              type="checkbox"
              checked={allowDuplicates}
              onChange={(e) => setAllowDuplicates(e.target.checked)}
              className="mt-0.5 rounded-sm text-primary"
            />
            <div>
              <span className="block font-label text-label-md text-surface-on-surface">
                Allow duplicate conversions
              </span>
              <span className="block font-body text-body-sm text-surface-variant">
                When enabled, multiple conversions can be recorded for the same click ID (e.g.
                upsells or recurring leads).
              </span>
            </div>
          </label>

          <div className="grid grid-cols-3 gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-surface-on-surface">Payout type</label>
              <select
                value={payoutType}
                onChange={(e) => setPayoutType(e.target.value as 'CPA' | 'CPL' | 'RevShare')}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
              >
                {PAYOUT_TYPES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-surface-on-surface">Currency</label>
              <input
                type="text"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-surface-on-surface">Hold days</label>
              <input
                type="number"
                min={0}
                max={180}
                value={holdDays}
                onChange={(e) => setHoldDays(Number(e.target.value))}
                className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm tabular-nums"
              />
            </div>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
