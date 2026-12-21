import { useCallback, useEffect, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest, getStoredToken } from '../lib/api';
import { useRange } from '../stores/useRange';
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  Modal,
  Tabs,
  useToast,
} from '../components/ui';

const ALL_DIMS = ['date', 'offer', 'publisher', 'network', 'country', 'device', 'os', 'sub1'] as const;

const PRESETS = [
  { label: 'Networks Report', groupBy: ['network'] },
  { label: 'Offers Report', groupBy: ['offer'] },
  { label: 'Publishers Report', groupBy: ['publisher'] },
  { label: 'Daily Margin', groupBy: ['date'] },
  { label: 'Offer × Publisher', groupBy: ['offer', 'publisher'] },
  { label: 'Mobile vs Desktop', groupBy: ['device'] },
];

interface ReportRow {
  dimensions: Record<string, string>;
  clicks: number;
  uniqueClicks: number;
  conversions: number;
  approvedConversions?: number;
  uncheckedConversions?: number;
  sharePct?: number;
  cr: number;
  revenueMinor: number;
  payoutMinor: number;
  profitMinor: number;
  marginPct: number;
}

export function ReportsPage() {
  const range = useRange();
  const { showToast } = useToast();

  const [groupBy, setGroupBy] = useState<string[]>(['date']);
  const [compare, setCompare] = useState(false);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [totals, setTotals] = useState<Omit<ReportRow, 'dimensions'> | null>(null);
  const [savedViews, setSavedViews] = useState<Array<{ id: string; name: string; config: { groupBy?: string[] } }>>([]);
  const [activeView, setActiveView] = useState('custom');
  const [loading, setLoading] = useState(false);

  const [saveModal, setSaveModal] = useState(false);
  const [viewName, setViewName] = useState('');
  const [schedModal, setSchedModal] = useState(false);
  const [schedEmails, setSchedEmails] = useState('');
  const [schedFreq, setSchedFreq] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const runReport = useCallback(
    async (dims = groupBy) => {
      setLoading(true);
      try {
        const res = await apiRequest<{ rows: ReportRow[]; totals: Omit<ReportRow, 'dimensions'> }>(
          '/reports/run',
          {
            method: 'POST',
            body: JSON.stringify({
              groupBy: dims,
              metrics: ['clicks', 'uniqueClicks', 'conversions', 'cr', 'revenueMinor', 'payoutMinor', 'profitMinor', 'marginPct'],
              range: { from: range.from, to: range.to },
              tz: range.tz,
              compare,
            }),
          },
        );
        setRows(res.rows);
        setTotals(res.totals);
      } finally {
        setLoading(false);
      }
    },
    [groupBy, range.from, range.to, range.tz, compare],
  );

  const loadSaved = useCallback(async () => {
    const res = await apiRequest<{ data: typeof savedViews }>('/reports/saved');
    setSavedViews(res.data);
  }, []);

  useEffect(() => {
    void loadSaved();
    void runReport();
  }, [loadSaved, runReport]);

  const toggleDim = (dim: string) => {
    setGroupBy((prev) => {
      if (prev.includes(dim)) return prev.filter((d) => d !== dim);
      if (prev.length >= 3) return prev;
      return [...prev, dim];
    });
  };

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    const apiBase = import.meta.env.VITE_API_URL ?? '/api/v1';
    const token = getStoredToken();
    const res = await fetch(`${apiBase}/reports/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        format,
        groupBy,
        metrics: ['clicks', 'conversions', 'cr', 'revenueMinor', 'payoutMinor', 'profitMinor'],
        range: { from: range.from, to: range.to },
        tz: range.tz,
      }),
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `report.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: ColumnDef<ReportRow>[] = [
    ...groupBy.map((g) => ({
      id: `dim_${g}`,
      header: g.toUpperCase(),
      cell: ({ row }: { row: { original: ReportRow } }) => row.original.dimensions[g] || '—',
    })),
    { accessorKey: 'clicks', header: 'Clicks', meta: { align: 'end' } },
    { accessorKey: 'uniqueClicks', header: 'Unique', meta: { align: 'end' } },
    {
      accessorKey: 'approvedConversions',
      header: 'Approved',
      meta: { align: 'end' },
      cell: ({ row }) => row.original.approvedConversions ?? row.original.conversions,
    },
    {
      accessorKey: 'uncheckedConversions',
      header: 'Unchecked',
      meta: { align: 'end' },
      cell: ({ row }) => row.original.uncheckedConversions ?? 0,
    },
    { accessorKey: 'conversions', header: 'Total Conv.', meta: { align: 'end' } },
    {
      accessorKey: 'sharePct',
      header: 'Share %',
      meta: { align: 'end' },
      cell: ({ row }) => `${(row.original.sharePct ?? 0).toFixed(1)}%`,
    },
    {
      accessorKey: 'cr',
      header: 'CR %',
      meta: { align: 'end' },
      cell: ({ row }) => `${row.original.cr.toFixed(2)}%`,
    },
    {
      accessorKey: 'revenueMinor',
      header: 'Revenue',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.revenueMinor, 'PKR'),
    },
    {
      accessorKey: 'payoutMinor',
      header: 'Payout',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.payoutMinor, 'PKR'),
    },
    {
      accessorKey: 'profitMinor',
      header: 'Profit',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.profitMinor, 'PKR'),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Report Builder</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Group by up to 3 dimensions with timezone-accurate rollups.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-xs">
          <Button size="sm" variant="secondary" onClick={() => setSaveModal(true)}>
            Save view
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setSchedModal(true)}>
            Schedule
          </Button>
          <Button size="sm" variant="secondary" onClick={() => handleExport('csv')}>
            CSV
          </Button>
          <Button size="sm" variant="secondary" onClick={() => handleExport('xlsx')}>
            XLSX
          </Button>
          <Button size="sm" variant="secondary" onClick={() => handleExport('pdf')}>
            PDF
          </Button>
        </div>
      </div>

      {savedViews.length > 0 && (
        <Tabs
          value={activeView}
          onChange={(id) => {
            setActiveView(id);
            const found = savedViews.find((v) => v.id === id);
            if (found?.config.groupBy) {
              setGroupBy(found.config.groupBy);
              void runReport(found.config.groupBy);
            }
          }}
          items={[
            { id: 'custom', label: 'Custom' },
            ...savedViews.map((v) => ({ id: v.id, label: v.name })),
          ]}
        />
      )}

      <Card>
        <div className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <span className="font-label text-label-sm text-surface-variant me-2">Presets:</span>
            {PRESETS.map((p) => (
              <Button
                key={p.label}
                size="sm"
                variant="secondary"
                onClick={() => {
                  setGroupBy(p.groupBy);
                  void runReport(p.groupBy);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-label text-label-sm text-surface-variant me-1">Group by (max 3):</span>
              {ALL_DIMS.map((d) => (
                <Button
                  key={d}
                  size="sm"
                  variant={groupBy.includes(d) ? 'primary' : 'ghost'}
                  onClick={() => toggleDim(d)}
                >
                  {d}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-gutter-md">
              <label className="inline-flex items-center gap-1.5 font-body text-body-sm">
                <input
                  type="checkbox"
                  checked={compare}
                  onChange={(e) => setCompare(e.target.checked)}
                />
                <span>Compare previous period</span>
              </label>
              <Button size="sm" onClick={() => void runReport()}>
                Run report
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <DataTable
        data={rows}
        columns={columns}
        page={1}
        pageSize={50}
        total={rows.length}
        onPageChange={() => undefined}
        loading={loading}
        totals={
          totals
            ? {
                ...(groupBy[0] ? { [`dim_${groupBy[0]}`]: 'Totals' } : {}),
                clicks: totals.clicks,
                uniqueClicks: totals.uniqueClicks,
                conversions: totals.conversions,
                cr: `${totals.cr.toFixed(2)}%`,
                revenueMinor: formatMoney(totals.revenueMinor, 'PKR'),
                payoutMinor: formatMoney(totals.payoutMinor, 'PKR'),
                profitMinor: formatMoney(totals.profitMinor, 'PKR'),
              }
            : undefined
        }
        emptyState={
          <EmptyState
            icon="bar_chart"
            title="No data for this report"
            description="Adjust your date range or grouping dimensions."
          />
        }
      />

      <Modal
        open={saveModal}
        onClose={() => setSaveModal(false)}
        title="Save report view"
        footer={
          <Button
            onClick={async () => {
              await apiRequest('/reports/saved', {
                method: 'POST',
                body: JSON.stringify({ name: viewName, config: { groupBy } }),
              });
              setSaveModal(false);
              setViewName('');
              await loadSaved();
              showToast({ message: 'Report view saved', tone: 'success' });
            }}
          >
            Save
          </Button>
        }
      >
        <input
          type="text"
          value={viewName}
          onChange={(e) => setViewName(e.target.value)}
          placeholder="View name"
          className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
        />
      </Modal>

      <Modal
        open={schedModal}
        onClose={() => setSchedModal(false)}
        title="Schedule report email"
        footer={
          <Button
            onClick={async () => {
              await apiRequest('/reports/schedule', {
                method: 'POST',
                body: JSON.stringify({
                  name: `Scheduled ${groupBy.join(' x ')}`,
                  config: { groupBy },
                  schedule: {
                    frequency: schedFreq,
                    emails: schedEmails.split(',').map((e) => e.trim()).filter(Boolean),
                    format: 'csv',
                  },
                }),
              });
              setSchedModal(false);
              showToast({ message: 'Report schedule saved', tone: 'success' });
            }}
          >
            Save schedule
          </Button>
        }
      >
        <div className="flex flex-col gap-gutter-md">
          <select
            value={schedFreq}
            onChange={(e) => setSchedFreq(e.target.value as 'daily' | 'weekly' | 'monthly')}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </select>
          <input
            type="text"
            value={schedEmails}
            onChange={(e) => setSchedEmails(e.target.value)}
            placeholder="ops@company.com, finance@company.com"
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
        </div>
      </Modal>
    </div>
  );
}
