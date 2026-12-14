import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import { SettingsSecurityPage } from '../../pages/SettingsSecurityPage';
import { Button, Card, useToast } from '../../components/ui';

interface SecurityPolicy {
  twoFactorRequiredRoles: string[];
  loginAlertsEnabled: boolean;
  sessionTimeoutMinutes: number;
}

interface AuditRow {
  id: string;
  actor_email: string | null;
  actor_name: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
  at: string;
}

const ALL_ROLES = ['owner', 'manager', 'finance', 'publisher', 'sub_publisher'] as const;

export function SecurityAuditTab() {
  const { showToast } = useToast();
  const [policy, setPolicy] = useState<SecurityPolicy>({
    twoFactorRequiredRoles: [],
    loginAlertsEnabled: true,
    sessionTimeoutMinutes: 1440,
  });
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [entityFilter, setEntityFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [selectedDiff, setSelectedDiff] = useState<AuditRow | null>(null);

  const loadPolicy = async () => {
    try {
      const res = await apiRequest<{ security: SecurityPolicy }>('/settings/security');
      setPolicy(res.security);
    } catch {
      // ignore if restricted
    }
  };

  const loadLogs = async () => {
    try {
      const params = new URLSearchParams({ limit: '25' });
      if (entityFilter) params.set('entityType', entityFilter);
      if (actionFilter) params.set('action', actionFilter);
      const res = await apiRequest<{ data: AuditRow[] }>(`/audit-log?${params.toString()}`);
      setLogs(res.data);
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to load audit log',
        tone: 'error',
      });
    }
  };

  useEffect(() => {
    void loadPolicy();
    void loadLogs();
  }, []);

  const toggleRole2fa = (role: string) => {
    const exists = policy.twoFactorRequiredRoles.includes(role);
    setPolicy({
      ...policy,
      twoFactorRequiredRoles: exists
        ? policy.twoFactorRequiredRoles.filter((r) => r !== role)
        : [...policy.twoFactorRequiredRoles, role],
    });
  };

  const savePolicy = async () => {
    try {
      await apiRequest('/settings/security', {
        method: 'PATCH',
        body: JSON.stringify(policy),
      });
      showToast({ message: 'Security policy saved', tone: 'success' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to save security policy',
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-headline text-headline-md mb-1">Workspace Security Policy</h2>
        <p className="text-body-sm text-surface-variant mb-4">
          Enforce two-factor authentication per role, configure login alerts, and set idle session timeout.
        </p>

        <div className="space-y-4">
          <div>
            <div className="text-label-md mb-2">Require 2FA for roles</div>
            <div className="flex flex-wrap gap-3">
              {ALL_ROLES.map((r) => (
                <label key={r} className="inline-flex items-center gap-2 text-body-sm">
                  <input
                    type="checkbox"
                    checked={policy.twoFactorRequiredRoles.includes(r)}
                    onChange={() => toggleRole2fa(r)}
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-body-sm">
            <input
              type="checkbox"
              checked={policy.loginAlertsEnabled}
              onChange={(e) => setPolicy({ ...policy, loginAlertsEnabled: e.target.checked })}
            />
            <span>Send login alert emails on new device sign-in</span>
          </label>

          <div>
            <label className="block text-label-md mb-1" htmlFor="session-timeout-input">
              Session timeout (minutes)
            </label>
            <input
              id="session-timeout-input"
              type="number"
              min={15}
              max={43200}
              value={policy.sessionTimeoutMinutes}
              onChange={(e) => setPolicy({ ...policy, sessionTimeoutMinutes: Number(e.target.value) })}
              className="w-40 rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-1.5 text-body-sm"
            />
          </div>

          <Button onClick={() => void savePolicy()}>Save security policy</Button>
        </div>
      </Card>

      <SettingsSecurityPage />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-headline text-headline-md">Audit Log</h2>
            <p className="text-body-sm text-surface-variant">
              Immutable trail of administrative actions with before/after diffs.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Entity (e.g. offer, user)"
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-2.5 py-1.5 text-body-sm"
            />
            <input
              type="text"
              placeholder="Action filter"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-2.5 py-1.5 text-body-sm"
            />
            <Button variant="secondary" size="sm" onClick={() => void loadLogs()}>
              Filter
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                <th className="py-2 text-start">Time</th>
                <th className="py-2 text-start">Actor</th>
                <th className="py-2 text-start">Action</th>
                <th className="py-2 text-start">Entity</th>
                <th className="py-2 text-end">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {logs.map((row) => (
                <tr key={row.id}>
                  <td className="py-2 font-mono text-mono-sm">{new Date(row.at).toLocaleString()}</td>
                  <td className="py-2">{row.actor_email ?? row.actor_role}</td>
                  <td className="py-2 font-mono text-mono-sm">{row.action}</td>
                  <td className="py-2">{row.entity_type}</td>
                  <td className="py-2 text-end">
                    <Button variant="ghost" size="sm" onClick={() => setSelectedDiff(row)}>
                      View diff
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selectedDiff && (
          <div className="mt-4 rounded-md border border-outline-variant p-4 bg-surface-low">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-mono-sm font-semibold">{selectedDiff.action}</span>
              <Button variant="ghost" size="sm" onClick={() => setSelectedDiff(null)}>
                Close
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-mono-sm font-mono">
              <div>
                <div className="text-label-sm mb-1">Before</div>
                <pre className="overflow-auto rounded bg-surface text-surface-on-surface p-2 text-xs">
                  {JSON.stringify(selectedDiff.before ?? {}, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-label-sm mb-1">After</div>
                <pre className="overflow-auto rounded bg-surface text-surface-on-surface p-2 text-xs">
                  {JSON.stringify(selectedDiff.after ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
