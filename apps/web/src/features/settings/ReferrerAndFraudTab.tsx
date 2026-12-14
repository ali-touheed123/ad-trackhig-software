import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { Button, Card, useToast } from '../../components/ui';

interface ExclusionRow {
  id: string;
  publisher_id: string;
  display_code: string;
  publisher_name: string;
}

interface PublisherOption {
  id: string;
  display_code: string;
  name: string;
}

interface FraudRuleRow {
  id: string;
  rule_type: string;
  enabled: boolean;
  weight: number;
  action: 'flag' | 'hold' | 'block';
  config: Record<string, unknown>;
}

interface BlocklistRow {
  id: string;
  ip_or_cidr: string;
  reason: string;
}

export function ReferrerRulesTab() {
  const { showToast } = useToast();
  const [exclusions, setExclusions] = useState<ExclusionRow[]>([]);
  const [publishers, setPublishers] = useState<PublisherOption[]>([]);
  const [selectedPub, setSelectedPub] = useState('');

  const load = async () => {
    try {
      const [exRes, pubRes] = await Promise.all([
        apiRequest<{ data: ExclusionRow[] }>('/settings/referrer-exclusions'),
        apiRequest<{ data: PublisherOption[] }>('/publishers?limit=100'),
      ]);
      setExclusions(exRes.data);
      setPublishers(pubRes.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPub) return;
    try {
      await apiRequest('/settings/referrer-exclusions', {
        method: 'POST',
        body: JSON.stringify({ publisherId: selectedPub }),
      });
      setSelectedPub('');
      showToast({ message: 'Publisher added to referral-exclusion list', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to add exclusion',
        tone: 'error',
      });
    }
  };

  const handleRemove = async (publisherId: string) => {
    await apiRequest(`/settings/referrer-exclusions/${publisherId}`, { method: 'DELETE' });
    showToast({ message: 'Publisher removed from exclusion list', tone: 'info' });
    await load();
  };

  return (
    <Card>
      <h2 className="font-headline text-headline-md mb-1">Referrer Rules & Exclusion List</h2>
      <p className="text-body-sm text-surface-variant mb-4">
        When an offer uses a social or search referrer (Facebook, Google, or YouTube), clicks normally pass through an
        intermediate bounce page so the network sees the chosen referrer. Publishers on this exclusion list skip the
        bounce hop and redirect directly to the offer URL.
      </p>

      <form onSubmit={handleAdd} className="flex flex-wrap gap-3 mb-5">
        <select
          value={selectedPub}
          onChange={(e) => setSelectedPub(e.target.value)}
          className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm min-w-[260px]"
        >
          <option value="">Select publisher...</option>
          {publishers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.display_code} — {p.name}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={!selectedPub}>
          Add to exclusion list
        </Button>
      </form>

      <div className="divide-y divide-outline-variant">
        {exclusions.length === 0 ? (
          <p className="text-body-sm text-surface-variant py-4">
            No publishers excluded. All traffic uses the offer's configured referrer mode.
          </p>
        ) : (
          exclusions.map((ex) => (
            <div key={ex.id} className="py-3 flex items-center justify-between">
              <div>
                <span className="font-mono text-mono-sm me-2">{ex.display_code}</span>
                <span className="text-body-sm font-medium">{ex.publisher_name}</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void handleRemove(ex.publisher_id)}>
                Remove
              </Button>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export function FraudRulesTab() {
  const { showToast } = useToast();
  const [rules, setRules] = useState<FraudRuleRow[]>([]);
  const [blocklist, setBlocklist] = useState<BlocklistRow[]>([]);
  const [ipInput, setIpInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');

  const load = async () => {
    try {
      const res = await apiRequest<{ rules: FraudRuleRow[]; blocklist: BlocklistRow[] }>(
        '/settings/fraud-rules',
      );
      setRules(res.rules);
      setBlocklist(res.blocklist);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateRule = async (rule: FraudRuleRow, patch: Partial<FraudRuleRow>) => {
    try {
      await apiRequest(`/settings/fraud-rules/${rule.rule_type}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      showToast({ message: `Updated ${rule.rule_type}`, tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to update rule',
        tone: 'error',
      });
    }
  };

  const addBlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!ipInput.trim()) return;
    try {
      await apiRequest('/settings/fraud-rules/blocklist', {
        method: 'POST',
        body: JSON.stringify({ ipOrCidr: ipInput.trim(), reason: reasonInput.trim() || 'Manual block' }),
      });
      setIpInput('');
      setReasonInput('');
      showToast({ message: 'IP added to tracker blocklist', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to block IP',
        tone: 'error',
      });
    }
  };

  const removeBlock = async (id: string) => {
    await apiRequest(`/settings/fraud-rules/blocklist/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-headline text-headline-md mb-1">Fraud Detection Rules</h2>
        <p className="text-body-sm text-surface-variant mb-4">
          Configure scoring weights and automated actions (flag, hold in review queue, or block) evaluated on tracker clicks and postbacks.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                <th className="py-2 text-start">Rule</th>
                <th className="py-2 text-start">Enabled</th>
                <th className="py-2 text-start">Weight (0–1)</th>
                <th className="py-2 text-start">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {rules.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 font-mono text-mono-sm">{r.rule_type}</td>
                  <td className="py-3">
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) => void updateRule(r, { enabled: e.target.checked })}
                    />
                  </td>
                  <td className="py-3">
                    <input
                      type="number"
                      step="0.05"
                      min={0}
                      max={1}
                      defaultValue={r.weight}
                      onBlur={(e) => void updateRule(r, { weight: Number(e.target.value) })}
                      className="w-24 rounded border border-outline-variant bg-surface text-surface-on-surface px-2 py-1 text-body-sm"
                    />
                  </td>
                  <td className="py-3">
                    <select
                      value={r.action}
                      onChange={(e) =>
                        void updateRule(r, { action: e.target.value as 'flag' | 'hold' | 'block' })
                      }
                      className="rounded border border-outline-variant bg-surface text-surface-on-surface px-2 py-1 text-body-sm"
                    >
                      <option value="flag">flag</option>
                      <option value="hold">hold</option>
                      <option value="block">block</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h3 className="font-headline text-headline-sm mb-2">Tracker IP Blocklist</h3>
        <form onSubmit={addBlock} className="flex flex-wrap gap-3 mb-4">
          <input
            type="text"
            placeholder="IP or CIDR (e.g. 203.0.113.10)"
            value={ipInput}
            onChange={(e) => setIpInput(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 font-mono text-mono-sm"
          />
          <input
            type="text"
            placeholder="Reason"
            value={reasonInput}
            onChange={(e) => setReasonInput(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <Button type="submit">Block IP</Button>
        </form>

        <div className="divide-y divide-outline-variant">
          {blocklist.map((b) => (
            <div key={b.id} className="py-2 flex items-center justify-between text-body-sm">
              <div>
                <span className="font-mono text-mono-sm me-3">{b.ip_or_cidr}</span>
                <span className="text-surface-variant">{b.reason}</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void removeBlock(b.id)}>
                Unblock
              </Button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
