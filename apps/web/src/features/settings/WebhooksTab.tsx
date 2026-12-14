import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { Button, Card, StatusPill, useToast } from '../../components/ui';

const EVENTS = [
  'click.blocked',
  'conversion.created',
  'conversion.approved',
  'conversion.rejected',
  'offer.capped',
  'payout.paid',
] as const;

interface WebhookRow {
  id: string;
  name: string;
  url: string;
  events: string[];
  status: 'active' | 'paused';
  secret_masked: string;
}

interface DeliveryRow {
  id: string;
  event_type: string;
  status: 'delivered' | 'failed';
  http_status: number;
  response_body: string;
  attempts: number;
  created_at: string;
}

export function WebhooksTab() {
  const { showToast } = useToast();
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>(['conversion.approved']);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [activeWhId, setActiveWhId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);

  const load = async () => {
    try {
      const res = await apiRequest<{ data: WebhookRow[] }>('/settings/webhooks');
      setWebhooks(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const loadDeliveries = async (id: string) => {
    setActiveWhId(id);
    const res = await apiRequest<{ data: DeliveryRow[] }>(`/settings/webhooks/${id}/deliveries`);
    setDeliveries(res.data);
  };

  const toggleEvent = (ev: string) => {
    setSelectedEvents((prev) =>
      prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
    );
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ webhook: { id: string; secret: string } }>('/settings/webhooks', {
        method: 'POST',
        body: JSON.stringify({ name, url, events: selectedEvents }),
      });
      setCreatedSecret(res.webhook.secret);
      setName('');
      setUrl('');
      showToast({ message: 'Webhook endpoint added', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to create webhook',
        tone: 'error',
      });
    }
  };

  const handleTest = async (id: string) => {
    try {
      await apiRequest(`/settings/webhooks/${id}/test`, { method: 'POST', body: JSON.stringify({}) });
      showToast({ message: 'Test event dispatched', tone: 'info' });
      await loadDeliveries(id);
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Test failed',
        tone: 'error',
      });
    }
  };

  const handleRetry = async (whId: string, deliveryId: string) => {
    await apiRequest(`/settings/webhooks/${whId}/deliveries/${deliveryId}/retry`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await loadDeliveries(whId);
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/settings/webhooks/${id}`, { method: 'DELETE' });
    if (activeWhId === id) setActiveWhId(null);
    await load();
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-headline text-headline-md mb-1">Webhooks</h2>
        <p className="text-body-sm text-surface-variant mb-4">
          Receive signed HMAC-SHA256 payloads (<span className="font-mono">X-Brand-Signature</span>) for real-time tracking events.
        </p>

        {createdSecret && (
          <div className="mb-4 rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-950/30 p-3 text-body-sm">
            <div className="font-semibold mb-1">Copy your webhook signing secret now:</div>
            <code className="font-mono text-mono-sm break-all">{createdSecret}</code>
          </div>
        )}

        <form onSubmit={handleCreate} className="space-y-3 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Endpoint name (e.g. Data Warehouse)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            />
            <input
              type="url"
              required
              placeholder="https://example.com/webhooks/brand"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 font-mono text-mono-sm"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            {EVENTS.map((ev) => (
              <label key={ev} className="inline-flex items-center gap-1.5 text-body-sm">
                <input
                  type="checkbox"
                  checked={selectedEvents.includes(ev)}
                  onChange={() => toggleEvent(ev)}
                />
                <span className="font-mono text-xs">{ev}</span>
              </label>
            ))}
          </div>
          <Button type="submit" disabled={selectedEvents.length === 0}>
            Add webhook endpoint
          </Button>
        </form>

        <div className="divide-y divide-outline-variant">
          {webhooks.map((wh) => (
            <div key={wh.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-medium flex items-center gap-2">
                  <span>{wh.name}</span>
                  <StatusPill status={wh.status} label={wh.status} />
                </div>
                <div className="font-mono text-xs text-surface-variant">{wh.url}</div>
                <div className="text-xs text-surface-variant mt-0.5">
                  Events: {wh.events.join(', ')} · Secret: <span className="font-mono">{wh.secret_masked}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => void handleTest(wh.id)}>
                  Send test
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void loadDeliveries(wh.id)}>
                  Deliveries
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void handleDelete(wh.id)}>
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {activeWhId && (
        <Card>
          <h3 className="font-headline text-headline-sm mb-3">Delivery Log</h3>
          <div className="divide-y divide-outline-variant text-body-sm">
            {deliveries.length === 0 ? (
              <p className="text-surface-variant py-2">No deliveries recorded yet.</p>
            ) : (
              deliveries.map((d) => (
                <div key={d.id} className="py-2 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-mono text-xs me-2">{d.event_type}</span>
                    <StatusPill
                      status={d.status === 'delivered' ? 'active' : 'error'}
                      label={`${d.status} (${d.http_status})`}
                    />
                    <span className="ms-2 text-xs text-surface-variant">
                      Attempt #{d.attempts} · {new Date(d.created_at).toLocaleString()}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleRetry(activeWhId, d.id)}
                  >
                    Retry
                  </Button>
                </div>
              ))
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
