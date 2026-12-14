import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { Badge, Button, Card, MultiSelect, StatusPill, useToast } from '../components/ui';

const TEMPLATES = [
  { id: 'high_payout', label: 'New high-payout offer', heading: 'New High-Payout Offer Live', body: 'Check out our latest US Insurance campaign with increased CPA.' },
  { id: 'cap_warn', label: 'Cap warning 90%', heading: 'Daily Cap 90% Reached', body: 'Traffic is approaching the daily cap. Prepare fallback routing.' },
  { id: 'payout_batch', label: 'Payout batch processed', heading: 'Payout Batch Sent', body: 'Your scheduled payout batch has been processed.' },
  { id: 'reengage', label: 'Re-engagement 14d inactive', heading: 'New Offers Waiting for You', body: 'Log in to grab fresh tracking links for top-converting campaigns.' },
  { id: 'blank', label: 'Blank', heading: '', body: '' },
];

interface NotificationRow {
  id: string;
  heading: string;
  body: string;
  channels: string[];
  deliveries: number;
  reads: number;
  sent_at: string | null;
}

export function NotificationsPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [template, setTemplate] = useState('blank');
  const [heading, setHeading] = useState('');
  const [body, setBody] = useState('');
  const [audienceType, setAudienceType] = useState<'all' | 'tier' | 'inactive_days' | 'selected'>('all');
  const [selectedPubs, setSelectedPubs] = useState<string[]>([]);
  const [channels, setChannels] = useState<Array<'in_app' | 'email' | 'telegram'>>(['in_app']);

  const load = useCallback(async () => {
    const res = await apiRequest<{ data: NotificationRow[] }>('/notifications');
    setRows(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const applyTemplate = (id: string) => {
    setTemplate(id);
    const t = TEMPLATES.find((x) => x.id === id);
    if (t) {
      setHeading(t.heading);
      setBody(t.body);
    }
  };

  const toggleChannel = (ch: 'in_app' | 'email' | 'telegram') => {
    setChannels((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/notifications', {
        method: 'POST',
        body: JSON.stringify({
          heading,
          body,
          template,
          audience: {
            type: audienceType,
            ids: audienceType === 'selected' ? selectedPubs : undefined,
          },
          channels,
        }),
      });
      setHeading('');
      setBody('');
      showToast({ message: 'Notification sent', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Send failed', tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Notifications</h1>
        <p className="font-body text-body-sm text-surface-variant">
          Broadcast announcements to publishers across In-App, Email, and Telegram.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl">
        <Card title="Compose">
          <form onSubmit={handleSend} className="flex flex-col gap-gutter-md">
            <select
              value={template}
              onChange={(e) => applyTemplate(e.target.value)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
            >
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  Template: {t.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              required
              value={heading}
              onChange={(e) => setHeading(e.target.value)}
              placeholder="Heading"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
            <textarea
              rows={4}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Message body…"
              className="rounded-md bg-surface border border-outline-variant p-2 font-body text-body-sm"
            />

            <select
              value={audienceType}
              onChange={(e) => setAudienceType(e.target.value as typeof audienceType)}
              className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
            >
              <option value="all">All active publishers</option>
              <option value="tier">By tier (Standard)</option>
              <option value="inactive_days">Inactive 14+ days</option>
              <option value="selected">Selected publishers</option>
            </select>

            {audienceType === 'selected' && (
              <MultiSelect
                label="Select publishers"
                value={selectedPubs}
                onChange={setSelectedPubs}
                loadOptions={async (q) => {
                  const res = await apiRequest<{ data: Array<{ id: string; name: string; display_code: string }> }>(
                    `/publishers?q=${encodeURIComponent(q)}&pageSize=25`,
                  );
                  return res.data.map((p) => ({ id: p.id, label: p.name, meta: p.display_code }));
                }}
              />
            )}

            <div className="flex flex-wrap gap-gutter-sm">
              {(['in_app', 'email', 'telegram'] as const).map((ch) => (
                <label key={ch} className="inline-flex items-center gap-1.5 font-body text-body-sm">
                  <input
                    type="checkbox"
                    checked={channels.includes(ch)}
                    onChange={() => toggleChannel(ch)}
                  />
                  <span>{ch}</span>
                </label>
              ))}
            </div>

            <Button type="submit" disabled={channels.length === 0}>
              Send notification
            </Button>
          </form>
        </Card>

        <Card title="Delivery History" padded={false}>
          <div className="divide-y divide-outline-variant text-body-sm">
            {rows.length === 0 ? (
              <div className="p-gutter-xl text-surface-variant">No notifications sent yet.</div>
            ) : (
              rows.map((r) => (
                <div key={r.id} className="px-gutter-xl py-gutter-md flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-label text-surface-on-surface truncate">{r.heading}</div>
                    <div className="flex gap-1 mt-1">
                      {r.channels.map((c) => (
                        <Badge key={c} tone="neutral">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="text-end shrink-0 font-mono text-mono-xs tabular-nums">
                    <div>{r.deliveries} sent · {r.reads} read</div>
                    <StatusPill status={r.sent_at ? 'active' : 'pending'} label={r.sent_at ? 'Sent' : 'Scheduled'} />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
