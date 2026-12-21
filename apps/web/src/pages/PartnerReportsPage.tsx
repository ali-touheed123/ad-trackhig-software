import { useCallback, useEffect, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import { useRange } from '../stores/useRange';
import { Button, DataTable, LineChartCard, StatusPill, Tabs } from '../components/ui';

interface PartnerReportRow {
  dimensions: Record<string, string>;
  clicks: number;
  conversions: number;
  approvedConversions?: number;
  uncheckedConversions?: number;
  sharePct?: number;
  cr: number;
  epcMinor: number;
  earningsMinor: number;
}

interface PartnerClickRow {
  click_id: string;
  offer_id: string;
  at: string;
  ip: string;
  country: string;
  device: string;
  os: string;
  browser: string;
  status: string;
}

interface PartnerConvRow {
  id: string;
  click_id: string;
  status: string;
  payout_minor: number;
  currency: string;
  at: string;
  offers?: { name: string; display_code: string } | null;
}

export function PartnerReportsPage() {
  const range = useRange();
  const [view, setView] = useState<'date' | 'offer' | 'country' | 'sub1' | 'clicks' | 'conversions'>('date');
  const [rows, setRows] = useState<PartnerReportRow[]>([]);
  const [totals, setTotals] = useState<Omit<PartnerReportRow, 'dimensions'> | null>(null);
  const [clicks, setClicks] = useState<PartnerClickRow[]>([]);
  const [convs, setConvs] = useState<PartnerConvRow[]>([]);
  const [offerFilter, setOfferFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [deviceFilter, setDeviceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [offers, setOffers] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void apiRequest<{ data: Array<{ id: string; name: string }> }>('/partner/offers')
      .then((res) => setOffers(res.data))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (view === 'clicks') {
        const qs = new URLSearchParams({ from: range.from, to: range.to });
        if (offerFilter) qs.set('offerId', offerFilter);
        if (countryFilter) qs.set('country', countryFilter);
        if (deviceFilter) qs.set('device', deviceFilter);
        if (statusFilter) qs.set('status', statusFilter);
        const res = await apiRequest<{ data: PartnerClickRow[] }>(`/partner/clicks?${qs.toString()}`);
        setClicks(res.data);
      } else if (view === 'conversions') {
        const qs = new URLSearchParams();
        if (offerFilter) qs.set('offerId', offerFilter);
        if (statusFilter) qs.set('status', statusFilter);
        const res = await apiRequest<{ data: PartnerConvRow[] }>(`/partner/conversions?${qs.toString()}`);
        setConvs(res.data);
      } else {
        const qs = new URLSearchParams({
          from: range.from,
          to: range.to,
          tz: range.tz,
          groupBy: view,
        });
        const res = await apiRequest<{
          rows: PartnerReportRow[];
          totals: Omit<PartnerReportRow, 'dimensions'>;
        }>(`/partner/reports?${qs.toString()}`);
        setRows(res.rows);
        setTotals(res.totals);
      }
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, range.tz, view, offerFilter, countryFilter, deviceFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    let lines: string[] = [];
    if (view === 'clicks') {
      lines = [
        'click_id,at,offer_id,ip,country,device,os,browser,status',
        ...clicks.map((c) =>
          [c.click_id, c.at, c.offer_id, c.ip, c.country, c.device, c.os, c.browser, c.status].join(','),
        ),
      ];
    } else if (view === 'conversions') {
      lines = [
        'id,click_id,at,offer,status,payout',
        ...convs.map((c) =>
          [c.id, c.click_id, c.at, JSON.stringify(c.offers?.name ?? ''), c.status, (c.payout_minor / 100).toFixed(2)].join(','),
        ),
      ];
    } else {
      lines = [
        `${view},clicks,approved,unchecked,total_conv,share_pct,cr,epc,earnings`,
        ...rows.map((r) =>
          [
            JSON.stringify(r.dimensions[view] ?? ''),
            r.clicks,
            r.approvedConversions ?? r.conversions,
            r.uncheckedConversions ?? 0,
            r.conversions,
            r.sharePct ?? 0,
            r.cr,
            (r.epcMinor / 100).toFixed(2),
            (r.earningsMinor / 100).toFixed(2),
          ].join(','),
        ),
      ];
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `partner-${view}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cols: ColumnDef<PartnerReportRow>[] = [
    {
      id: 'dim',
      header: view.toUpperCase(),
      cell: ({ row }) => row.original.dimensions[view] || '—',
    },
    { accessorKey: 'clicks', header: 'Clicks', meta: { align: 'end' } },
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
    { accessorKey: 'conversions', header: 'Total', meta: { align: 'end' } },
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
      accessorKey: 'epcMinor',
      header: 'EPC',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.epcMinor, 'PKR'),
    },
    {
      accessorKey: 'earningsMinor',
      header: 'Earnings',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.earningsMinor, 'PKR'),
    },
  ];

  const clickCols: ColumnDef<PartnerClickRow>[] = [
    { accessorKey: 'click_id', header: 'Click ID', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.click_id}</span> },
    { accessorKey: 'at', header: 'Time', cell: ({ row }) => new Date(row.original.at).toLocaleString() },
    { accessorKey: 'country', header: 'Country' },
    { accessorKey: 'device', header: 'Device' },
    { accessorKey: 'ip', header: 'IP', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.ip}</span> },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusPill status={row.original.status === 'blocked' ? 'error' : 'active'} label={row.original.status} /> },
  ];

  const convCols: ColumnDef<PartnerConvRow>[] = [
    { accessorKey: 'click_id', header: 'Click ID', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.click_id}</span> },
    { id: 'offer', header: 'Offer', cell: ({ row }) => row.original.offers?.name ?? '—' },
    { accessorKey: 'at', header: 'Time', cell: ({ row }) => new Date(row.original.at).toLocaleString() },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusPill status={row.original.status === 'approved' ? 'active' : 'pending'} label={row.original.status} /> },
    { accessorKey: 'payout_minor', header: 'Payout', meta: { align: 'end' }, cell: ({ row }) => formatMoney(row.original.payout_minor, row.original.currency || 'PKR') },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Reports</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Performance breakdown, clicks log, and conversions.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={exportCsv}>
          Export CSV
        </Button>
      </div>

      <Tabs
        value={view}
        onChange={(v) => setView(v as typeof view)}
        items={[
          { id: 'date', label: 'Daily' },
          { id: 'offer', label: 'By Offer' },
          { id: 'country', label: 'By Country' },
          { id: 'sub1', label: 'By Sub1' },
          { id: 'clicks', label: 'Clicks' },
          { id: 'conversions', label: 'Conversions' },
        ]}
      />

      {(view === 'clicks' || view === 'conversions') && (
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <select
            value={offerFilter}
            onChange={(e) => setOfferFilter(e.target.value)}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
          >
            <option value="">All offers</option>
            {offers.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          {view === 'clicks' && (
            <>
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
              >
                <option value="">All countries</option>
                <option value="US">US</option>
                <option value="CA">CA</option>
                <option value="GB">GB</option>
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
            </>
          )}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
          >
            <option value="">All statuses</option>
            {view === 'clicks' ? (
              <>
                <option value="valid">Valid</option>
                <option value="blocked">Blocked</option>
                <option value="converted">Converted</option>
              </>
            ) : (
              <>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </>
            )}
          </select>
        </div>
      )}

      {view === 'date' && (
        <LineChartCard
          title="Daily Clicks"
          data={rows.map((r) => ({ bucket: r.dimensions.date ?? '', clicks: r.clicks }))}
          xKey="bucket"
          yKey="clicks"
        />
      )}

      {view === 'clicks' ? (
        <DataTable data={clicks} columns={clickCols} page={1} pageSize={50} total={clicks.length} onPageChange={() => undefined} loading={loading} />
      ) : view === 'conversions' ? (
        <DataTable data={convs} columns={convCols} page={1} pageSize={50} total={convs.length} onPageChange={() => undefined} loading={loading} />
      ) : (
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
                  approvedConversions: totals.approvedConversions ?? totals.conversions,
                  uncheckedConversions: totals.uncheckedConversions ?? 0,
                  conversions: totals.conversions,
                  sharePct: '100%',
                  cr: `${totals.cr.toFixed(2)}%`,
                  epcMinor: formatMoney(totals.epcMinor, 'PKR'),
                  earningsMinor: formatMoney(totals.earningsMinor, 'PKR'),
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
