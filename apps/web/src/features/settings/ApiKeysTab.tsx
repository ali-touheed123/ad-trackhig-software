import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { Button, Card, ConfirmDialog, StatusPill, useToast } from '../../components/ui';

const AVAILABLE_SCOPES = [
  'offers:read',
  'offers:write',
  'publishers:read',
  'publishers:write',
  'reports:read',
  'traffic:read',
  'finance:read',
] as const;

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  rate_limit_per_min: number;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function ApiKeysTab() {
  const { showToast } = useToast();
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['offers:read', 'reports:read']);
  const [rateLimit, setRateLimit] = useState(120);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await apiRequest<{ data: ApiKeyRow[] }>('/settings/api-keys');
      setKeys(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleScope = (s: string) => {
    setScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ rawKey: string }>('/settings/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name, scopes, rateLimitPerMin: rateLimit }),
      });
      setRawKey(res.rawKey);
      setName('');
      showToast({ message: 'API key created', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to create API key',
        tone: 'error',
      });
    }
  };

  const handleRevoke = async (id: string) => {
    await apiRequest(`/settings/api-keys/${id}`, { method: 'DELETE' });
    setRevokeTarget(null);
    showToast({ message: 'API key revoked immediately', tone: 'info' });
    await load();
  };

  return (
    <Card>
      <h2 className="font-headline text-headline-md mb-1">API Keys</h2>
      <p className="text-body-sm text-surface-variant mb-4">
        Authenticate server-to-server calls to <span className="font-mono">/api/v1</span> using{' '}
        <span className="font-mono">Authorization: Bearer ba_live_...</span>. Keys are stored hashed and shown only once.
      </p>

      {rawKey && (
        <div className="mb-4 rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-950/30 p-3 text-body-sm">
          <div className="font-semibold mb-1">Copy this API key now — it will not be shown again:</div>
          <code className="font-mono text-mono-sm break-all">{rawKey}</code>
        </div>
      )}

      <form onSubmit={handleCreate} className="space-y-3 mb-6">
        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            required
            placeholder="Key name (e.g. BI Sync)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm min-w-[220px]"
          />
          <input
            type="number"
            min={10}
            max={5000}
            value={rateLimit}
            onChange={(e) => setRateLimit(Number(e.target.value))}
            className="w-36 rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
            aria-label="Rate limit per minute"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          {AVAILABLE_SCOPES.map((s) => (
            <label key={s} className="inline-flex items-center gap-1.5 text-body-sm">
              <input type="checkbox" checked={scopes.includes(s)} onChange={() => toggleScope(s)} />
              <span className="font-mono text-xs">{s}</span>
            </label>
          ))}
        </div>
        <Button type="submit" disabled={scopes.length === 0}>
          Generate API key
        </Button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-start text-body-sm">
          <thead>
            <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
              <th className="py-2 text-start">Name</th>
              <th className="py-2 text-start">Prefix</th>
              <th className="py-2 text-start">Scopes</th>
              <th className="py-2 text-start">Last used</th>
              <th className="py-2 text-start">Status</th>
              <th className="py-2 text-end">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {keys.map((k) => (
              <tr key={k.id}>
                <td className="py-2.5 font-medium">{k.name}</td>
                <td className="py-2.5 font-mono text-xs">{k.key_prefix}•••</td>
                <td className="py-2.5 font-mono text-xs">{k.scopes.join(', ')}</td>
                <td className="py-2.5 text-xs">
                  {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : 'Never'}
                </td>
                <td className="py-2.5">
                  <StatusPill
                    status={k.revoked_at ? 'error' : 'active'}
                    label={k.revoked_at ? 'Revoked' : 'Active'}
                  />
                </td>
                <td className="py-2.5 text-end">
                  {!k.revoked_at && (
                    <Button variant="ghost" size="sm" onClick={() => setRevokeTarget(k.id)}>
                      Revoke
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke API key?"
        description="Any integrations using this key will immediately receive 401 Unauthorized."
        confirmLabel="Revoke key"
        tone="danger"
        onConfirm={() => {
          if (revokeTarget) void handleRevoke(revokeTarget);
        }}
        onClose={() => setRevokeTarget(null)}
      />
    </Card>
  );
}
