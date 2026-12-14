import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { Button, Card, StatusPill, Tabs, useToast } from '../components/ui';

interface RuleRow {
  id: string;
  name: string;
  trigger_type: string;
  action_type: string;
  require_confirm: boolean;
  status: 'active' | 'paused';
  run_count: number;
  last_ran_at: string | null;
}

interface RunRow {
  id: string;
  status: 'completed' | 'pending_confirm' | 'confirmed' | 'dismissed';
  summary: string;
  at: string;
  automation_rules?: { name: string } | null;
}

export function AutomationsPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'rules' | 'activity'>('rules');
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [runs, setRuns] = useState<RunRow[]>([]);

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState('offer_expiring');
  const [actionType, setActionType] = useState('alert');
  const [requireConfirm, setRequireConfirm] = useState(true);

  const load = useCallback(async () => {
    const [rRes, runRes] = await Promise.all([
      apiRequest<{ data: RuleRow[] }>('/automations'),
      apiRequest<{ data: RunRow[] }>('/automations/runs'),
    ]);
    setRules(rRes.data);
    setRuns(runRes.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/automations', {
      method: 'POST',
      body: JSON.stringify({ name, triggerType, actionType, requireConfirm }),
    });
    setName('');
    showToast({ message: 'Automation rule created', tone: 'success' });
    await load();
  };

  const pendingConfirms = runs.filter((r) => r.status === 'pending_confirm');

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Automations</h1>
        <p className="font-body text-body-sm text-surface-variant">
          Automated monitoring rules with one-click confirmation safeguards.
        </p>
      </div>

      {pendingConfirms.length > 0 && (
        <Card title={`Pending Confirmations (${pendingConfirms.length})`}>
          <div className="divide-y divide-outline-variant">
            {pendingConfirms.map((p) => (
              <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                <span className="font-body text-body-sm">{p.summary}</span>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    onClick={async () => {
                      await apiRequest(`/automations/runs/${p.id}/confirm`, {
                        method: 'POST',
                        body: JSON.stringify({}),
                      });
                      await load();
                    }}
                  >
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await apiRequest(`/automations/runs/${p.id}/dismiss`, {
                        method: 'POST',
                        body: JSON.stringify({}),
                      });
                      await load();
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="New Rule (When → Then)">
        <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-gutter-sm">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Rule name"
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <select
            value={triggerType}
            onChange={(e) => setTriggerType(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            <option value="offer_expiring">When: Offer expiring ≤3d</option>
            <option value="cap_reached">When: Cap reached</option>
            <option value="clicks_no_conversions">When: ≥100 clicks &amp; 0 conv.</option>
            <option value="proxy_traffic">When: Proxy/fraud traffic spike</option>
            <option value="unchecked_conversion">When: Pending conversion passes threshold</option>
          </select>
          <select
            value={actionType}
            onChange={(e) => setActionType(e.target.value)}
            className="rounded-md bg-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          >
            <option value="alert">Then: Alert</option>
            <option value="pause_offer">Then: Pause offer</option>
            <option value="use_fallback">Then: Use fallback</option>
            <option value="block_click">Then: Block IP</option>
            <option value="auto_approve">Then: Auto-approve</option>
          </select>
          <label className="inline-flex items-center gap-1.5 font-body text-body-sm">
            <input
              type="checkbox"
              checked={requireConfirm}
              onChange={(e) => setRequireConfirm(e.target.checked)}
            />
            <span>Require confirm</span>
          </label>
          <Button type="submit">Create rule</Button>
        </form>
      </Card>

      <Tabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          { id: 'rules', label: 'Rules', count: rules.length },
          { id: 'activity', label: 'Activity log', count: runs.length },
        ]}
      />

      {tab === 'rules' ? (
        <Card padded={false}>
          <div className="divide-y divide-outline-variant text-body-sm">
            {rules.map((r) => (
              <div key={r.id} className="px-gutter-xl py-gutter-md flex items-center justify-between gap-2">
                <div>
                  <div className="font-label text-surface-on-surface">{r.name}</div>
                  <div className="font-mono text-mono-xs text-surface-variant">
                    {r.trigger_type} → {r.action_type} · {r.run_count} runs
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={r.status === 'active' ? 'active' : 'paused'} label={r.status} />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await apiRequest(`/automations/${r.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: r.status === 'active' ? 'paused' : 'active' }),
                      });
                      await load();
                    }}
                  >
                    {r.status === 'active' ? 'Pause' : 'Enable'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card padded={false}>
          <div className="divide-y divide-outline-variant text-body-sm">
            {runs.map((run) => (
              <div key={run.id} className="px-gutter-xl py-gutter-md flex items-center justify-between gap-2">
                <span>{run.summary}</span>
                <StatusPill
                  status={run.status === 'completed' || run.status === 'confirmed' ? 'active' : 'pending'}
                  label={run.status}
                />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
