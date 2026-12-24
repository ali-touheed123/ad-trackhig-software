import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { apiRequest } from '../lib/api';
import {
  Button,
  ConfirmDialog,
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

interface DomainRow {
  id: string;
  name: string;
  status: 'active' | 'pending_dns' | 'failing' | 'disabled';
  ssl_status: 'valid' | 'awaiting' | 'renewal_failed';
  last_check_at: string | null;
  offerCount: number;
  activeOfferCount: number;
}

export function DomainsPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<DomainRow[]>([]);
  const [trackerIp, setTrackerIp] = useState('127.0.0.1');
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [domainName, setDomainName] = useState('');
  const [disableTarget, setDisableTarget] = useState<DomainRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (q) params.set('q', q);
      const res = await apiRequest<{ data: DomainRow[]; total: number; trackerIp: string }>(
        `/domains?${params.toString()}`,
      );
      setRows(res.data);
      setTotal(res.total);
      setTrackerIp(res.trackerIp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load domains');
    } finally {
      setLoading(false);
    }
  }, [page, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/domains', {
        method: 'POST',
        body: JSON.stringify({ name: domainName }),
      });
      setDomainName('');
      setDrawerOpen(false);
      showToast({ message: 'Domain added — run Check DNS after configuring A record', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Add failed', tone: 'error' });
    }
  };

  const handleCheckDns = async (id: string) => {
    try {
      const res = await apiRequest<{ domain: DomainRow; dns: { verified: boolean } }>(
        `/domains/${id}/check-dns`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      showToast({
        message: res.dns.verified ? 'DNS verified — domain is active' : 'DNS check failed — record not matching',
        tone: res.dns.verified ? 'success' : 'error',
      });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'DNS check failed', tone: 'error' });
    }
  };

  const toggleDomainStatus = async (row: DomainRow) => {
    const nextStatus = row.status === 'disabled' ? 'pending_dns' : 'disabled';
    await apiRequest(`/domains/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    showToast({ message: `Domain ${nextStatus === 'disabled' ? 'disabled' : 're-enabled'}`, tone: 'info' });
    await load();
  };

  const columns: ColumnDef<DomainRow>[] = [
    {
      accessorKey: 'name',
      header: 'Domain',
      cell: ({ row }) => <span className="font-mono text-mono-sm">{row.original.name}</span>,
    },
    {
      accessorKey: 'status',
      header: 'DNS Status',
      cell: ({ row }) => {
        const s = row.original.status;
        const kind = s === 'active' ? 'active' : s === 'pending_dns' ? 'pending' : s === 'failing' ? 'error' : 'paused';
        const label =
          s === 'active'
            ? 'Connected'
            : s === 'pending_dns'
              ? 'Waiting for DNS'
              : s === 'failing'
                ? 'DNS Mismatch'
                : 'Disabled';
        return <StatusPill status={kind} label={label} />;
      },
    },
    {
      accessorKey: 'ssl_status',
      header: 'SSL',
      cell: ({ row }) => {
        const s = row.original.ssl_status;
        const kind = s === 'valid' ? 'active' : s === 'awaiting' ? 'pending' : 'error';
        const label = s === 'valid' ? 'SSL Active' : s === 'awaiting' ? 'Pending SSL' : 'SSL Failed';
        return <StatusPill status={kind} label={label} />;
      },
    },
    {
      accessorKey: 'offerCount',
      header: 'Offers',
      meta: { align: 'end' },
    },
    {
      accessorKey: 'last_check_at',
      header: 'Last Check',
      cell: ({ row }) =>
        row.original.last_check_at
          ? new Date(row.original.last_check_at).toLocaleString()
          : 'Never',
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="sm" variant="secondary" onClick={() => handleCheckDns(row.original.id)}>
            Check DNS
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (row.original.status !== 'disabled' && row.original.activeOfferCount > 0) {
                setDisableTarget(row.original);
              } else {
                void toggleDomainStatus(row.original);
              }
            }}
          >
            {row.original.status === 'disabled' ? 'Enable' : 'Disable'}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Tracking Domains</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Domains your offer links and postbacks run on. Point your domain at Namecheap/Cloudflare, then click Check DNS.
          </p>
        </div>
        <Button
          onClick={() => setDrawerOpen(true)}
          leftIcon={<Icon name="add" className="text-headline-sm" />}
        >
          Add domain
        </Button>
      </div>

      <div className="max-w-sm">
        <SearchInput value={q} onChange={(v) => { setPage(1); setQ(v); }} placeholder="Search domains…" />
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
          loading={loading}
          emptyState={
            <EmptyState
              icon="language"
              tone="primary"
              title="No domains yet"
              description="Connect a custom tracking domain to route publisher clicks."
              action={<Button onClick={() => setDrawerOpen(true)}>Add domain</Button>}
            />
          }
        />
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add tracking domain"
        subtitle="Step 1: Point your domain at your DNS provider. Step 2: Add it below and click Check DNS."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="domain-form">
              Add domain
            </Button>
          </>
        }
      >
        <form id="domain-form" onSubmit={handleAdd} className="flex flex-col gap-gutter-lg">
          <div className="flex flex-col gap-gutter-sm p-gutter-md rounded-md bg-surface-low border border-outline-variant">
            <div className="font-label text-label-md text-surface-on-surface">
              Step 1 — Add this DNS record at Namecheap / Cloudflare
            </div>
            <CopyField
              label="For root domain (e.g. novadrive.agency) — A Record (@)"
              value={trackerIp && trackerIp !== '127.0.0.1' ? trackerIp : '76.76.21.21'}
            />
            <CopyField
              label="Or for subdomain (e.g. trk.novadrive.agency) — CNAME Record"
              value="cname.vercel-dns.com"
            />
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <label className="font-label text-label-md text-surface-on-surface">
              Step 2 — Enter domain name (without https://)
            </label>
            <input
              type="text"
              required
              value={domainName}
              onChange={(e) => setDomainName(e.target.value)}
              placeholder="novadrive.agency or trk.novadrive.agency"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
            />
          </div>

          <p className="font-body text-body-sm text-surface-variant p-gutter-md rounded-md bg-surface-low border border-outline-variant">
            After adding the domain, click <strong>Check DNS</strong> on the table row. Links on this domain will start recording clicks as soon as status shows <strong>Connected</strong>.
          </p>
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(disableTarget)}
        onClose={() => setDisableTarget(null)}
        onConfirm={() => {
          if (disableTarget) void toggleDomainStatus(disableTarget);
        }}
        title="Disable active tracking domain?"
        description={
          disableTarget
            ? `${disableTarget.name} is currently used by ${disableTarget.activeOfferCount} active offer(s). Disabling it will stop tracking links on this host.`
            : ''
        }
        confirmLabel="Disable domain"
        tone="danger"
      />
    </div>
  );
}
