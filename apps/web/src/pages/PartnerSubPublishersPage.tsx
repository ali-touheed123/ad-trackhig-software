import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, setStoredAuth } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface SubPub {
  id: string;
  display_code: string;
  name: string;
  email: string;
  status: 'active' | 'pending' | 'paused';
  created_at?: string;
}

export function PartnerSubPublishersPage() {
  const navigate = useNavigate();
  const { refreshMe } = useAuth();
  const { showToast } = useToast();
  const [rows, setRows] = useState<SubPub[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const load = useCallback(async () => {
    const res = await apiRequest<{ data: SubPub[] }>('/partner/sub-publishers');
    setRows(res.data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/partner/sub-publishers', {
        method: 'POST',
        body: JSON.stringify({ name, email, password: password || undefined }),
      });
      setName('');
      setEmail('');
      setPassword('');
      showToast({
        message: password ? 'Sub-publisher created' : 'Sub-publisher invited',
        tone: 'success',
      });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Create failed', tone: 'error' });
    }
  };

  const handleToggleStatus = async (row: SubPub) => {
    const next = row.status === 'active' ? 'paused' : 'active';
    await apiRequest(`/partner/sub-publishers/${row.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    showToast({ message: `Sub-publisher ${next}`, tone: 'info' });
    await load();
  };

  const handleLoginAs = async (id: string) => {
    const res = await apiRequest<{ accessToken: string }>(`/partner/sub-publishers/${id}/login-as`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setStoredAuth(res.accessToken, null);
    await refreshMe();
    navigate('/partner');
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <h1 className="font-headline text-headline-lg text-surface-on-surface">Sub-publishers</h1>

      <Card title="Add Sub-publisher">
        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-4 gap-gutter-sm">
          <input
            type="text"
            required
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md bg-surface text-surface-on-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-md bg-surface text-surface-on-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <input
            type="password"
            minLength={8}
            placeholder="Password (optional, min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-md bg-surface text-surface-on-surface border border-outline-variant px-2 py-1.5 font-body text-body-sm"
          />
          <Button type="submit">{password.trim().length >= 8 ? 'Add sub-publisher' : 'Send invite'}</Button>
        </form>
      </Card>

      <Card title="Your Sub-publishers" padded={false}>
        <div className="divide-y divide-outline-variant text-body-sm">
          {rows.length === 0 ? (
            <div className="p-gutter-xl text-surface-variant">No sub-publishers yet.</div>
          ) : (
            rows.map((r) => (
              <div key={r.id} className="px-gutter-xl py-gutter-md flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-mono-xs me-2 text-surface-variant">{r.display_code}</span>
                  <span className="font-medium">{r.name}</span>{' '}
                  <span className="text-surface-variant">({r.email})</span>
                  {r.created_at && (
                    <span className="ms-2 text-xs text-surface-variant">
                      · Added {new Date(r.created_at).toLocaleDateString()}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill status={r.status === 'active' ? 'active' : 'pending'} label={r.status} />
                  <Button size="sm" variant="secondary" onClick={() => void handleLoginAs(r.id)}>
                    Log in as
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void handleToggleStatus(r)}>
                    {r.status === 'active' ? 'Pause' : 'Activate'}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
