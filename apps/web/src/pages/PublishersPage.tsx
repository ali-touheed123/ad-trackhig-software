import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest, setStoredAuth } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Icon,
  MultiSelect,
  SearchInput,
  StatusPill,
  Tabs,
  useToast,
} from '../components/ui';

interface PublisherRow {
  id: string;
  display_code: string;
  name: string;
  company: string;
  email: string;
  type: 'publisher' | 'sub_publisher';
  status: 'active' | 'pending' | 'paused';
  balanceMinor: number;
  online: boolean;
  last_active_at?: string | null;
  metrics: { clicks: number; conversions: number };
}

interface ApplicationRow {
  id: string;
  application_code: string;
  name: string;
  company: string;
  email: string;
  traffic_sources: string[];
  estimated_monthly_clicks: string;
  status: 'pending' | 'approved' | 'rejected';
}

const MACROS = ['{click_id}', '{payout}', '{offer_id}', '{sub1}', '{sub2}', '{status}'];

export function PublishersPage() {
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'all' | 'active' | 'pending' | 'paused' | 'activity' | 'applications'>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PublisherRow[]>([]);
  const [apps, setApps] = useState<ApplicationRow[]>([]);
  const [tabCounts, setTabCounts] = useState({ all: 0, active: 0, pending: 0, paused: 0 });
  const [pendingAppCount, setPendingAppCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pubType, setPubType] = useState<'publisher' | 'sub_publisher'>('publisher');
  const [parentId, setParentId] = useState('');
  const [postbackUrl, setPostbackUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [offerIds, setOfferIds] = useState<string[]>([]);
  const [assignAllActive, setAssignAllActive] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const appRes = await apiRequest<{ data: ApplicationRow[]; total: number }>(
        '/publisher-applications?status=pending&pageSize=50',
      );
      setApps(appRes.data);
      setPendingAppCount(appRes.total);

      if (tab !== 'applications') {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: tab === 'activity' ? '50' : '25',
          status: tab === 'activity' ? 'all' : tab,
        });
        if (typeFilter) params.set('type', typeFilter);
        if (q) params.set('q', q);
        const res = await apiRequest<{
          data: PublisherRow[];
          tabCounts: typeof tabCounts;
          total: number;
        }>(`/publishers?${params.toString()}`);
        setRows(res.data);
        setTabCounts(res.tabCounts);
        setTotal(res.total);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load publishers');
    } finally {
      setLoading(false);
    }
  }, [tab, typeFilter, q, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/publishers', {
        method: 'POST',
        body: JSON.stringify({
          name,
          company,
          email,
          password: password || undefined,
          type: pubType,
          parentPublisherId: pubType === 'sub_publisher' && parentId ? parentId : null,
          defaultPostbackUrl: postbackUrl,
          notes,
          offerIds,
          assignAllActive,
        }),
      });
      setDrawerOpen(false);
      setName('');
      setCompany('');
      setEmail('');
      setPassword('');
      showToast({
        message: password ? 'Publisher created and activated' : 'Publisher invited (invite link logged to mail_outbox)',
        tone: 'success',
      });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Create failed', tone: 'error' });
    }
  };

  const handleLoginAs = async (id: string) => {
    const res = await apiRequest<{ accessToken: string }>(`/publishers/${id}/login-as`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setStoredAuth(res.accessToken, null);
    await refreshMe();
    navigate('/partner');
  };

  const handleAppAction = async (id: string, action: 'approve' | 'reject') => {
    await apiRequest(`/publisher-applications/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    showToast({ message: `Application ${action}d`, tone: 'success' });
    await load();
  };

  const pubCols: ColumnDef<PublisherRow>[] = [
    {
      accessorKey: 'display_code',
      header: 'ID',
      cell: ({ row }) => (
        <Link
          to={`/app/publishers/${row.original.id}`}
          className="font-mono text-mono-xs text-primary hover:underline"
        >
          {row.original.display_code}
        </Link>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Publisher',
      cell: ({ row }) => (
        <Link to={`/app/publishers/${row.original.id}`} className="font-label hover:text-primary">
          {row.original.name}
        </Link>
      ),
    },
    {
      accessorKey: 'type',
      header: 'Type',
      cell: ({ row }) => (
        <Badge tone={row.original.type === 'sub_publisher' ? 'violet' : 'neutral'}>
          {row.original.type === 'sub_publisher' ? 'Sub-pub' : 'Direct'}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <StatusPill
          status={row.original.status === 'active' ? 'active' : row.original.status === 'pending' ? 'pending' : 'paused'}
          label={row.original.status}
        />
      ),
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
      accessorKey: 'balanceMinor',
      header: 'Balance',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.balanceMinor, 'PKR'),
    },
    {
      accessorKey: 'online',
      header: 'Activity',
      cell: ({ row }) => (
        <StatusPill status={row.original.online ? 'active' : 'paused'} label={row.original.online ? 'Online' : 'Offline'} />
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="secondary" onClick={() => handleLoginAs(row.original.id)}>
            Log in as
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              const next = row.original.status === 'active' ? 'paused' : 'active';
              await apiRequest(`/publishers/${row.original.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: next }),
              });
              await load();
            }}
          >
            {row.original.status === 'active' ? 'Pause' : 'Activate'}
          </Button>
        </div>
      ),
    },
  ];

  const activityCols: ColumnDef<PublisherRow>[] = [
    {
      accessorKey: 'display_code',
      header: 'Code',
      cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.display_code}</span>,
    },
    {
      accessorKey: 'name',
      header: 'Publisher',
      cell: ({ row }) => (
        <Link to={`/app/publishers/${row.original.id}`} className="font-medium text-primary hover:underline">
          {row.original.name}
        </Link>
      ),
    },
    { accessorKey: 'email', header: 'Email' },
    {
      accessorKey: 'type',
      header: 'Type',
      cell: ({ row }) => (
        <Badge tone="neutral">{row.original.type === 'sub_publisher' ? 'Sub-publisher' : 'Publisher'}</Badge>
      ),
    },
    {
      accessorKey: 'last_active_at',
      header: 'Last Activity',
      cell: ({ row }) => (
        <span className="font-mono text-mono-xs text-surface-variant">
          {row.original.last_active_at ? new Date(row.original.last_active_at).toLocaleString() : 'Never'}
        </span>
      ),
    },
    {
      accessorKey: 'online',
      header: 'Status',
      cell: ({ row }) => (
        <StatusPill status={row.original.online ? 'active' : 'paused'} label={row.original.online ? 'Online' : 'Offline'} />
      ),
    },
  ];

  const appCols: ColumnDef<ApplicationRow>[] = [
    {
      accessorKey: 'application_code',
      header: 'Code',
      cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.application_code}</span>,
    },
    { accessorKey: 'name', header: 'Applicant' },
    { accessorKey: 'company', header: 'Company' },
    { accessorKey: 'email', header: 'Email' },
    { accessorKey: 'estimated_monthly_clicks', header: 'Est. Volume' },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="primary" onClick={() => handleAppAction(row.original.id, 'approve')}>
            Approve
          </Button>
          <Button size="sm" variant="danger" onClick={() => handleAppAction(row.original.id, 'reject')}>
            Reject
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Publishers</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Manage affiliates, sub-publishers, payout overrides, and applications.
          </p>
        </div>
        <Button onClick={() => setDrawerOpen(true)} leftIcon={<Icon name="add" className="text-headline-sm" />}>
          Add publisher
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <Tabs
          value={tab}
          onChange={(t) => { setPage(1); setTab(t as typeof tab); }}
          items={[
            { id: 'all', label: 'All', count: tabCounts.all },
            { id: 'active', label: 'Active', count: tabCounts.active },
            { id: 'pending', label: 'Pending', count: tabCounts.pending },
            { id: 'paused', label: 'Paused', count: tabCounts.paused },
            { id: 'activity', label: 'Activity', count: tabCounts.all },
            { id: 'applications', label: 'Applications', count: pendingAppCount },
          ]}
        />

        {tab !== 'applications' && (
          <div className="flex items-center gap-gutter-sm">
            <SearchInput value={q} onChange={(v) => { setPage(1); setQ(v); }} placeholder="Search publishers…" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-8 rounded-md bg-surface border border-outline-variant px-2 font-body text-body-sm"
            >
              <option value="">All types</option>
              <option value="publisher">Direct</option>
              <option value="sub_publisher">Sub-publisher</option>
            </select>
          </div>
        )}
      </div>

      {error ? (
        <ErrorState description={error} onRetry={load} />
      ) : tab === 'applications' ? (
        <DataTable
          data={apps}
          columns={appCols}
          page={1}
          pageSize={50}
          total={apps.length}
          onPageChange={() => undefined}
          loading={loading}
          emptyState={
            <EmptyState
              icon="how_to_reg"
              title="No pending applications"
              description="Self-signups from /apply appear here for review."
            />
          }
        />
      ) : tab === 'activity' ? (
        <DataTable
          data={[...rows].sort((a, b) => {
            const ta = a.last_active_at ? new Date(a.last_active_at).getTime() : 0;
            const tb = b.last_active_at ? new Date(b.last_active_at).getTime() : 0;
            return tb - ta;
          })}
          columns={activityCols}
          page={page}
          pageSize={50}
          total={total}
          onPageChange={setPage}
          loading={loading}
          emptyState={
            <EmptyState
              icon="history"
              title="No publisher activity yet"
              description="Last activity timestamps appear here once publishers log in."
            />
          }
        />
      ) : (
        <DataTable
          data={rows}
          columns={pubCols}
          page={page}
          pageSize={25}
          total={total}
          onPageChange={setPage}
          loading={loading}
          emptyState={
            <EmptyState
              icon="group"
              tone="primary"
              title="No publishers yet"
              description="Invite your first publisher to start generating tracking links."
              action={<Button onClick={() => setDrawerOpen(true)}>Add publisher</Button>}
            />
          }
        />
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Add publisher"
        subtitle="Sends a one-time invite link; no admin-typed password."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="add-pub-form">
              {password.trim().length >= 8 ? 'Create publisher' : 'Send invite email'}
            </Button>
          </>
        }
      >
        <form id="add-pub-form" onSubmit={handleCreate} className="flex flex-col gap-gutter-md">
          <input
            type="text"
            required
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
          <input
            type="text"
            placeholder="Company"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
          <input
            type="email"
            required
            placeholder="Work email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
          <input
            type="password"
            minLength={8}
            placeholder="Password (optional, min 8 chars — leave blank to send invite)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />

          <select
            value={pubType}
            onChange={(e) => setPubType(e.target.value as 'publisher' | 'sub_publisher')}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            <option value="publisher">Direct publisher</option>
            <option value="sub_publisher">Sub-publisher (nested under parent)</option>
          </select>

          {pubType === 'sub_publisher' && (
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
            >
              <option value="">Select parent publisher…</option>
              {rows
                .filter((r) => r.type === 'publisher')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.display_code} — {r.name}
                  </option>
                ))}
            </select>
          )}

          <div className="flex flex-col gap-1">
            <label className="font-label text-label-sm">Default Postback URL</label>
            <input
              type="url"
              placeholder="https://pub.example.com/pb?c={click_id}&p={payout}"
              value={postbackUrl}
              onChange={(e) => setPostbackUrl(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-xs"
            />
            <div className="flex flex-wrap gap-1 mt-1">
              {MACROS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPostbackUrl((prev) => `${prev}${m}`)}
                  className="px-1.5 py-0.5 rounded-sm bg-surface-container font-mono text-mono-xs hover:bg-primary-container"
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-body text-body-sm">
            <input
              type="checkbox"
              checked={assignAllActive}
              onChange={(e) => setAssignAllActive(e.target.checked)}
            />
            <span>Assign all active offers</span>
          </label>

          {!assignAllActive && (
            <MultiSelect
              label="Assign offers"
              value={offerIds}
              onChange={setOfferIds}
              loadOptions={async (search) => {
                const res = await apiRequest<{
                  data: Array<{ id: string; name: string; display_code: string }>;
                }>(`/offers?q=${encodeURIComponent(search)}&pageSize=25`);
                return res.data.map((o) => ({ id: o.id, label: o.name, meta: o.display_code }));
              }}
            />
          )}

          <textarea
            rows={3}
            placeholder="Internal notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant p-2 font-body text-body-sm"
          />
        </form>
      </Drawer>
    </div>
  );
}
