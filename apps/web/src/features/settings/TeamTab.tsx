import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { Button, Card, StatusPill, useToast } from '../../components/ui';

interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'manager' | 'finance';
  status: 'active' | 'paused';
  totp_enabled: boolean;
  last_active_at: string | null;
}

export function TeamTab() {
  const { showToast } = useToast();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'owner' | 'manager' | 'finance'>('manager');
  const [inviting, setInviting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: TeamMember[] }>('/settings/team');
      setMembers(res.data);
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to load team',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      await apiRequest('/settings/team/invite', {
        method: 'POST',
        body: JSON.stringify({ name, email, role }),
      });
      setName('');
      setEmail('');
      setRole('manager');
      showToast({ message: 'Team member invited', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Invite failed',
        tone: 'error',
      });
    } finally {
      setInviting(false);
    }
  };

  const handleUpdate = async (id: string, patch: { role?: string; status?: string }) => {
    try {
      await apiRequest(`/settings/team/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      showToast({ message: 'Team member updated', tone: 'success' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Update failed',
        tone: 'error',
      });
    }
  };

  const handleDeactivate = async (id: string) => {
    try {
      await apiRequest(`/settings/team/${id}`, { method: 'DELETE' });
      showToast({ message: 'Team member deactivated', tone: 'info' });
      await load();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Deactivate failed',
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-headline text-headline-md mb-1">Account & Team</h2>
        <p className="text-body-sm text-surface-variant mb-4">
          Invite staff users, adjust roles, or deactivate access. The last active owner cannot be removed.
        </p>

        <form onSubmit={handleInvite} className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-6">
          <input
            type="text"
            required
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <input
            type="email"
            required
            placeholder="staff@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as 'owner' | 'manager' | 'finance')}
            className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          >
            <option value="manager">Manager</option>
            <option value="finance">Finance</option>
            <option value="owner">Owner</option>
          </select>
          <Button type="submit" disabled={inviting}>
            {inviting ? 'Inviting...' : 'Invite member'}
          </Button>
        </form>

        {loading ? (
          <div className="h-24 animate-pulse rounded bg-surface-container" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant text-label-sm text-surface-variant">
                  <th className="py-2 text-start">Member</th>
                  <th className="py-2 text-start">Role</th>
                  <th className="py-2 text-start">2FA</th>
                  <th className="py-2 text-start">Status</th>
                  <th className="py-2 text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3">
                      <div className="font-medium">{m.name}</div>
                      <div className="text-body-sm text-surface-variant">{m.email}</div>
                    </td>
                    <td className="py-3">
                      <select
                        aria-label={`Role for ${m.email}`}
                        value={m.role}
                        onChange={(e) => void handleUpdate(m.id, { role: e.target.value })}
                        className="rounded border border-outline-variant bg-surface text-surface-on-surface px-2 py-1 text-body-sm"
                      >
                        <option value="owner">owner</option>
                        <option value="manager">manager</option>
                        <option value="finance">finance</option>
                      </select>
                    </td>
                    <td className="py-3">
                      <StatusPill status={m.totp_enabled ? 'active' : 'paused'} label={m.totp_enabled ? 'Enabled' : 'Off'} />
                    </td>
                    <td className="py-3">
                      <StatusPill status={m.status === 'active' ? 'active' : 'paused'} label={m.status} />
                    </td>
                    <td className="py-3 text-end">
                      {m.status === 'active' ? (
                        <Button variant="ghost" size="sm" onClick={() => void handleDeactivate(m.id)}>
                          Deactivate
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => void handleUpdate(m.id, { status: 'active' })}>
                          Reactivate
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
