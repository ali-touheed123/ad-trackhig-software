import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { formatMoney } from '@brand-analytics/shared';
import { apiRequest } from '../lib/api';
import {
  Button,
  DataTable,
  ErrorState,
  KpiCard,
  Modal,
  StatusPill,
  Tabs,
  useToast,
} from '../components/ui';

interface BalanceRow {
  id: string;
  displayCode: string;
  name: string;
  methodLabel: string;
  cycle: string;
  minPayoutMinor: number;
  availableMinor: number;
  pendingMinor: number;
}

interface PayoutRequestRow {
  id: string;
  amount_minor: number;
  currency: string;
  method: string;
  status: 'requested' | 'approved' | 'paid' | 'rejected';
  tid?: string;
  sender_bank_name?: string;
  receiver_bank_name?: string;
  sender_account_no?: string;
  receiver_account_no?: string;
  created_at: string;
  publishers?: { display_code: string; name: string } | null;
}

interface InvoiceRow {
  id: string;
  number: string;
  period: string;
  amount_minor: number;
  currency: string;
  status: 'draft' | 'open' | 'paid' | 'overdue';
  networks?: { name: string } | null;
}

interface PaymentRow {
  id: string;
  direction: string;
  method: string;
  reference: string;
  tid?: string;
  sender_bank_name?: string;
  receiver_bank_name?: string;
  sender_account_no?: string;
  receiver_account_no?: string;
  amount_minor: number;
  currency: string;
  at: string;
}

export function FinancePage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'balances' | 'requests' | 'invoices' | 'payments'>('balances');
  const [summary, setSummary] = useState({
    totalOwedMinor: 0,
    paidThisMonthMinor: 0,
    paidDeltaPct: 0,
    receivedThisMonthMinor: 0,
  });
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [requests, setRequests] = useState<PayoutRequestRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adjOpen, setAdjOpen] = useState(false);
  const [adjPubId, setAdjPubId] = useState('');
  const [adjAmount, setAdjAmount] = useState('0');
  const [adjReason, setAdjReason] = useState('');

  const [invOpen, setInvOpen] = useState(false);
  const [invPeriod, setInvPeriod] = useState('Dec 2026');
  const [invAmount, setInvAmount] = useState('100000');

  const [bankTarget, setBankTarget] = useState<
    { kind: 'payout_request'; row: PayoutRequestRow } | { kind: 'invoice'; row: InvoiceRow } | null
  >(null);
  const [bankTid, setBankTid] = useState('');
  const [senderBankName, setSenderBankName] = useState('');
  const [receiverBankName, setReceiverBankName] = useState('');
  const [senderAccountNo, setSenderAccountNo] = useState('');
  const [receiverAccountNo, setReceiverAccountNo] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, balRes, reqRes, invRes, payRes] = await Promise.all([
        apiRequest<typeof summary>('/finance/summary'),
        apiRequest<{ data: BalanceRow[] }>('/finance/balances'),
        apiRequest<{ data: PayoutRequestRow[] }>('/finance/payout-requests'),
        apiRequest<{ data: InvoiceRow[] }>('/finance/invoices'),
        apiRequest<{ data: PaymentRow[] }>('/finance/payments'),
      ]);
      setSummary(sumRes);
      setBalances(balRes.data);
      setRequests(reqRes.data);
      setInvoices(invRes.data);
      setPayments(payRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load finance');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRunBatch = async (selected: BalanceRow[], clear: () => void) => {
    try {
      const res = await apiRequest<{ csvContent: string; items: unknown[] }>('/finance/payout-batches', {
        method: 'POST',
        body: JSON.stringify({ publisherIds: selected.map((s) => s.id), preview: false }),
      });
      const blob = new Blob([res.csvContent], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payout-batch-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      clear();
      showToast({ message: `Payout batch created (${res.items.length} publisher(s))`, tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Batch failed', tone: 'error' });
    }
  };

  const handleAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          publisherId: adjPubId,
          amountMinor: Number(adjAmount),
          reason: adjReason,
        }),
      });
      setAdjOpen(false);
      setAdjReason('');
      showToast({ message: 'Ledger adjustment recorded', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Adjustment failed', tone: 'error' });
    }
  };

  const balCols: ColumnDef<BalanceRow>[] = [
    { accessorKey: 'displayCode', header: 'Code' },
    { accessorKey: 'name', header: 'Publisher' },
    { accessorKey: 'methodLabel', header: 'Method' },
    { accessorKey: 'cycle', header: 'Cycle' },
    {
      accessorKey: 'pendingMinor',
      header: 'Pending Hold',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.pendingMinor, 'PKR'),
    },
    {
      accessorKey: 'availableMinor',
      header: 'Available',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.availableMinor, 'PKR'),
    },
  ];

  const reqCols: ColumnDef<PayoutRequestRow>[] = [
    { id: 'pub', header: 'Publisher', cell: ({ row }) => row.original.publishers?.name ?? '—' },
    { accessorKey: 'tid', header: 'TID', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.tid || '—'}</span> },
    { accessorKey: 'method', header: 'Method' },
    { accessorKey: 'sender_bank_name', header: 'Your Bank Name', cell: ({ row }) => row.original.sender_bank_name || '—' },
    { accessorKey: 'receiver_bank_name', header: 'Receiver Bank Name', cell: ({ row }) => row.original.receiver_bank_name || '—' },
    { accessorKey: 'sender_account_no', header: 'Your Account No', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.sender_account_no || '—'}</span> },
    { accessorKey: 'receiver_account_no', header: 'Receiver Account No', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.receiver_account_no || '—'}</span> },
    {
      accessorKey: 'amount_minor',
      header: 'Amount',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.amount_minor, row.original.currency || 'PKR'),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <StatusPill
          status={row.original.status === 'paid' || row.original.status === 'approved' ? 'active' : row.original.status === 'rejected' ? 'error' : 'pending'}
          label={row.original.status}
        />
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) =>
        (row.original.status === 'requested' || row.original.status === 'approved') && (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              onClick={() => {
                setBankTarget({ kind: 'payout_request', row: row.original });
                setBankTid(row.original.tid ?? '');
                setSenderBankName(row.original.sender_bank_name ?? '');
                setReceiverBankName(row.original.receiver_bank_name ?? '');
                setSenderAccountNo(row.original.sender_account_no ?? '');
                setReceiverAccountNo(row.original.receiver_account_no ?? '');
              }}
            >
              {row.original.status === 'approved' ? 'Mark paid' : 'Approve / Pay'}
            </Button>
            {row.original.status === 'requested' && (
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  await apiRequest(`/finance/payout-requests/${row.original.id}/reject`, {
                    method: 'POST',
                    body: JSON.stringify({ reason: 'Rejected by finance' }),
                  });
                  await load();
                }}
              >
                Reject
              </Button>
            )}
          </div>
        ),
    },
  ];

  const invCols: ColumnDef<InvoiceRow>[] = [
    { accessorKey: 'number', header: 'Invoice #' },
    { accessorKey: 'period', header: 'Period' },
    {
      accessorKey: 'amount_minor',
      header: 'Amount',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.amount_minor, row.original.currency),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <StatusPill status={row.original.status === 'paid' ? 'active' : 'pending'} label={row.original.status} />
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) =>
        row.original.status !== 'paid' && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setBankTarget({ kind: 'invoice', row: row.original });
              setBankTid('');
              setSenderBankName('');
              setReceiverBankName('');
              setSenderAccountNo('');
              setReceiverAccountNo('');
            }}
          >
            Mark paid
          </Button>
        ),
    },
  ];

  const payCols: ColumnDef<PaymentRow>[] = [
    { accessorKey: 'tid', header: 'TID', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.tid || row.original.reference || '—'}</span> },
    { accessorKey: 'method', header: 'Method' },
    { accessorKey: 'sender_bank_name', header: 'Your Bank Name', cell: ({ row }) => row.original.sender_bank_name || '—' },
    { accessorKey: 'receiver_bank_name', header: 'Receiver Bank Name', cell: ({ row }) => row.original.receiver_bank_name || '—' },
    { accessorKey: 'sender_account_no', header: 'Your Account No', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.sender_account_no || '—'}</span> },
    { accessorKey: 'receiver_account_no', header: 'Receiver Account No', cell: ({ row }) => <span className="font-mono text-mono-xs">{row.original.receiver_account_no || '—'}</span> },
    {
      accessorKey: 'amount_minor',
      header: 'Amount',
      meta: { align: 'end' },
      cell: ({ row }) => formatMoney(row.original.amount_minor, row.original.currency || 'PKR'),
    },
    {
      accessorKey: 'at',
      header: 'Date',
      cell: ({ row }) => new Date(row.original.at).toLocaleDateString(),
    },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Finance</h1>
          <p className="font-body text-body-sm text-surface-variant">
            Append-only publisher ledger, payout batches, and advertiser invoices.
          </p>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <Button variant="secondary" onClick={() => setAdjOpen(true)}>
            Manual adjustment
          </Button>
          <Button onClick={() => setInvOpen(true)}>New invoice</Button>
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
        <KpiCard
          label="Total owed to publishers"
          value={formatMoney(summary.totalOwedMinor, 'PKR')}
          accent="primary"
          icon="account_balance_wallet"
        />
        <KpiCard
          label="Paid this month"
          value={formatMoney(summary.paidThisMonthMinor, 'PKR')}
          delta={`${summary.paidDeltaPct >= 0 ? '+' : ''}${summary.paidDeltaPct}% vs last mo`}
          accent="teal"
          icon="payments"
        />
        <KpiCard
          label="Received this month"
          value={formatMoney(summary.receivedThisMonthMinor, 'PKR')}
          accent="blue"
          icon="receipt_long"
        />
      </section>

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          { id: 'balances', label: 'Balances', count: balances.length },
          { id: 'requests', label: 'Payout requests', count: requests.length },
          { id: 'invoices', label: 'Invoices', count: invoices.length },
          { id: 'payments', label: 'Payments received', count: payments.length },
        ]}
      />

      {error ? (
        <ErrorState description={error} onRetry={load} />
      ) : tab === 'balances' ? (
        <DataTable
          data={balances}
          columns={balCols}
          page={1}
          pageSize={50}
          total={balances.length}
          onPageChange={() => undefined}
          enableSelection
          loading={loading}
          bulkActions={(selected, clear) => (
            <Button size="sm" onClick={() => void handleRunBatch(selected, clear)}>
              Run payout batch ({selected.length})
            </Button>
          )}
        />
      ) : tab === 'requests' ? (
        <DataTable data={requests} columns={reqCols} page={1} pageSize={50} total={requests.length} onPageChange={() => undefined} loading={loading} />
      ) : tab === 'invoices' ? (
        <DataTable data={invoices} columns={invCols} page={1} pageSize={50} total={invoices.length} onPageChange={() => undefined} loading={loading} />
      ) : (
        <DataTable data={payments} columns={payCols} page={1} pageSize={50} total={payments.length} onPageChange={() => undefined} loading={loading} />
      )}

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Manual ledger adjustment">
        <form onSubmit={handleAdjustment} className="flex flex-col gap-gutter-md">
          <select
            required
            value={adjPubId}
            onChange={(e) => setAdjPubId(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            <option value="">Select publisher…</option>
            {balances.map((b) => (
              <option key={b.id} value={b.id}>
                {b.displayCode} — {b.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            required
            value={adjAmount}
            onChange={(e) => setAdjAmount(e.target.value)}
            placeholder="Signed minor units (e.g. 5000 or -2500)"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
          />
          <input
            type="text"
            required
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Mandatory reason"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <Button type="submit">Record adjustment</Button>
        </form>
      </Modal>

      <Modal open={Boolean(bankTarget)} onClose={() => setBankTarget(null)} title="Bank Transfer & TID Details">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!bankTarget) return;
            const payload = {
              tid: bankTid,
              senderBankName,
              receiverBankName,
              senderAccountNo,
              receiverAccountNo,
              markPaid: true,
            };
            if (bankTarget.kind === 'payout_request') {
              await apiRequest(`/finance/payout-requests/${bankTarget.row.id}/approve`, {
                method: 'POST',
                body: JSON.stringify(payload),
              });
            } else {
              await apiRequest(`/finance/invoices/${bankTarget.row.id}/mark-paid`, {
                method: 'POST',
                body: JSON.stringify(payload),
              });
            }
            setBankTarget(null);
            showToast({ message: 'Payment details saved', tone: 'success' });
            await load();
          }}
          className="flex flex-col gap-gutter-md"
        >
          <input
            type="text"
            value={bankTid}
            onChange={(e) => setBankTid(e.target.value)}
            placeholder="TID / Transaction Reference"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
          />
          <input
            type="text"
            value={senderBankName}
            onChange={(e) => setSenderBankName(e.target.value)}
            placeholder="Your Bank Name"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <input
            type="text"
            value={senderAccountNo}
            onChange={(e) => setSenderAccountNo(e.target.value)}
            placeholder="Your Account No"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
          />
          <input
            type="text"
            value={receiverBankName}
            onChange={(e) => setReceiverBankName(e.target.value)}
            placeholder="Receiver Bank Name"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <input
            type="text"
            value={receiverAccountNo}
            onChange={(e) => setReceiverAccountNo(e.target.value)}
            placeholder="Receiver Account No"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
          />
          <Button type="submit">Confirm &amp; Mark Paid</Button>
        </form>
      </Modal>

      <Modal open={invOpen} onClose={() => setInvOpen(false)} title="Create advertiser invoice">
        <div className="flex flex-col gap-gutter-md">
          <input
            type="text"
            value={invPeriod}
            onChange={(e) => setInvPeriod(e.target.value)}
            placeholder="Period (e.g. Dec 2026)"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <input
            type="number"
            value={invAmount}
            onChange={(e) => setInvAmount(e.target.value)}
            placeholder="Amount (minor units)"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-mono text-mono-sm"
          />
          <Button
            onClick={async () => {
              await apiRequest('/finance/invoices', {
                method: 'POST',
                body: JSON.stringify({ period: invPeriod, amountMinor: Number(invAmount) }),
              });
              setInvOpen(false);
              await load();
              showToast({ message: 'Invoice created', tone: 'success' });
            }}
          >
            Create invoice
          </Button>
        </div>
      </Modal>
    </div>
  );
}
