import { useCallback, useEffect, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { useRange } from '../stores/useRange';
import { Button, DataTable, LineChartCard, Tabs } from '../components/ui';

interface PartnerReportRow {
  dimensions: Record<string, string>;
  clicks: number;
  conversions: number;
  cr: number;
  epcMinor: number;
  earningsMinor: number;
}

export function PartnerReportsPage() {
  const range = useRange();
  const [groupBy, setGroupBy] = useState<'date' | 'offer' | 'country' | 'sub1'>('date');
  const [rows, setRows] = useState<PartnerReportRow[]>([]);
  const [totals, setTotals] = useState<Omit<PartnerReportRow, 'dimensions'> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        from: range.from,
        to: range.to,
        tz: range.tz,
        groupBy,
      });
      const res = await apiRequest<{
        rows: PartnerReportRow[];
        totals: Omit<PartnerReportRow, 'dimensions'>;
      }>(`/partner/reports?${qs.toString()}`);
      setRows(res.rows);
      setTotals(res.totals);
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, range.tz, groupBy]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    const lines = [`${groupBy},clicks,conversions,cr,epc_usd,earnings_usd`];
    for (const r of rows) {
      lines.push(
        `${JSON.stringify(r.dimensions[groupBy] ?? '')},${r.clicks},${r.conversions},${r.cr},${(r.epcMinor / 100).toFixed(2)},${(r.earningsMinor / 100).toFixed(2)}`,
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `partner-report-${groupBy}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cols: ColumnDef<PartnerReportRow>[] = [
    {
      id: 'dim',
      header: groupBy.toUpperCase(),
      cell: ({ row }) => row.original.dimensions[groupBy] || '—',
    },
    { accessorKey: 'clicks', header: 'Clicks', meta: { align: 'end' } },
    { accessorKey: 'conversions', header: 'Conv.', meta: { align: 'end' } },
    {
      accessorKey: 'cr',
      header: 'CR %',
      meta: { align: 'end' },
      cell: ({ row }) => `${row.original.cr.toFixed(2)}%`,
    },
    {
      accessorKey: 'epcMinor',
      header: 'EPC',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.epcMinor, 'USD'),
    },
    {
      accessorKey: 'earningsMinor',
      header: 'Earnings',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.earningsMinor, 'USD'),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Reports</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Performance breakdown by {groupBy}.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={exportCsv}>
          Export CSV
        </Button>
      </div>

      <Tabs
        value={groupBy}
        onChange={(v) => setGroupBy(v as typeof groupBy)}
        items={[
          { id: 'date', label: 'Daily' },
          { id: 'offer', label: 'By Offer' },
          { id: 'country', label: 'By Country' },
          { id: 'sub1', label: 'By Sub1' },
        ]}
      />

      {groupBy === 'date' && (
        <LineChartCard
          title="Daily Clicks"
          data={rows.map((r) => ({ bucket: r.dimensions.date ?? '', clicks: r.clicks }))}
          xKey="bucket"
          yKey="clicks"
        />
      )}

      <DataTable
        data={rows}
        columns={cols}
        page={1}
        pageSize={50}
        total={rows.length}
        onPageChange={() => undefined}
        loading={loading}
        totals={
          totals
            ? {
                dim: 'Totals',
                clicks: totals.clicks,
                conversions: totals.conversions,
                cr: `${totals.cr.toFixed(2)}%`,
                epcMinor: formatMoney(totals.epcMinor, 'USD'),
                earningsMinor: formatMoney(totals.earningsMinor, 'USD'),
              }
            : undefined
        }
      />
    </div>
  );
}
