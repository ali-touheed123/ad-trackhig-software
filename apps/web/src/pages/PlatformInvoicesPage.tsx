import { useEffect, useState } from 'react';
import { apiRequest, getStoredToken } from '../lib/api';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface InvoiceRow {
  id: string;
  display_code: string;
  account_name: string;
  plan_name: string;
  period_start: string;
  period_end: string;
  amount_minor: number;
  currency: string;
  status: 'draft' | 'open' | 'paid' | 'overdue';
  due_at: string;
}

export function PlatformInvoicesPage() {
  const { showToast } = useToast();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [graceDays, setGraceDays] = useState(7);

  const load = async () => {
    const res = await apiRequest<{
      data: InvoiceRow[];
      settings: { overdue_grace_days: number };
    }>('/platform/invoices');
    setInvoices(res.data);
    setGraceDays(res.settings.overdue_grace_days);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleGenerate = async () => {
    const res = await apiRequest<{ created: number }>('/platform/invoices/generate', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    showToast({ message: `Generated ${res.created} monthly invoice(s)`, tone: 'success' });
    await load();
  };

  const handleRemind = async (id: string) => {
    await apiRequest(`/platform/invoices/${id}/remind`, { method: 'POST', body: JSON.stringify({}) });
    showToast({ message: 'Reminder queued in mail outbox', tone: 'info' });
  };

  const handleMarkPaid = async (id: string) => {
    const reference = window.prompt('Payment reference (e.g. WIRE-2026-01):', `WIRE-${Date.now()}`);
    if (!reference) return;
    await apiRequest(`/platform/invoices/${id}/mark-paid`, {
      method: 'POST',
      body: JSON.stringify({ method: 'bank_transfer', reference }),
    });
    showToast({ message: 'Invoice marked paid', tone: 'success' });
    await load();
  };

  const handleAutoSuspend = async () => {
    if (!window.confirm('Suspend all operators with overdue invoices past the grace period?')) return;
    const res = await apiRequest<{ suspendedCount: number }>('/platform/invoices/auto-suspend-overdue', {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    });
    showToast({ message: `Suspended ${res.suspendedCount} overdue operator(s)`, tone: 'info' });
    await load();
  };

  const handleExportCsv = () => {
    const token = getStoredToken();
    const apiBase = import.meta.env.VITE_API_URL ?? '/api/v1';
    fetch(`${apiBase}/platform/invoices/export`, {
      headers: { authorization: `Bearer ${token}` },
    })
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'platform-invoices.csv';
        a.click();
        URL.revokeObjectURL(url);
      });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-headline-lg text-surface-on-surface">Platform Invoices</h1>
          <p className="text-body-sm text-surface-variant">
            Monthly operator billing, reminders, bank transfer reconciliation, and overdue grace enforcement ({graceDays}d).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={handleExportCsv}>Export CSV</Button>
          <Button variant="secondary" onClick={() => void handleGenerate()}>Generate monthly</Button>
          <Button variant="danger" onClick={() => void handleAutoSuspend()}>Auto-suspend overdue</Button>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                <th className="py-2 text-start">Invoice</th>
                <th className="py-2 text-start">Operator</th>
                <th className="py-2 text-start">Period</th>
                <th className="py-2 text-start">Amount</th>
                <th className="py-2 text-start">Status</th>
                <th className="py-2 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 font-mono">{inv.display_code}</td>
                  <td className="py-3">{inv.account_name}</td>
                  <td className="py-3 text-xs">{inv.period_start} → {inv.period_end}</td>
                  <td className="py-3 font-mono">
                    {new Intl.NumberFormat('en-US', { style: 'currency', currency: inv.currency || 'PKR' }).format(inv.amount_minor / 100)}
                  </td>
                  <td className="py-3">
                    <StatusPill
                      status={inv.status === 'paid' ? 'active' : inv.status === 'overdue' ? 'error' : 'pending'}
                      label={inv.status}
                    />
                  </td>
                  <td className="py-3 text-end space-x-2">
                    {inv.status !== 'paid' && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => void handleRemind(inv.id)}>
                          Remind
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => void handleMarkPaid(inv.id)}>
                          Mark paid
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
