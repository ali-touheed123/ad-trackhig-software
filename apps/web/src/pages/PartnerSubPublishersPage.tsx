import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface SubPub {
  id: string;
  display_code: string;
  name: string;
  email: string;
  status: string;
}

export function PartnerSubPublishersPage() {
  const { showToast } = useToast();
  const [rows, setRows] = useState<SubPub[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');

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
        body: JSON.stringify({ name, email }),
      });
      setName('');
      setEmail('');
      showToast({ message: 'Sub-publisher invited', tone: 'success' });
      await load();
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Invite failed', tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <h1 className="font-headline text-headline-lg text-surface-on-surface">Sub-publishers</h1>

      <Card title="Invite Sub-publisher">
        <form onSubmit={handleAdd} className="flex flex-wrap gap-gutter-sm">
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
          <Button type="submit">Send invite</Button>
        </form>
      </Card>

      <Card title="Your Sub-publishers" padded={false}>
        <div className="divide-y divide-outline-variant text-body-sm">
          {rows.length === 0 ? (
            <div className="p-gutter-xl text-surface-variant">No sub-publishers yet.</div>
          ) : (
            rows.map((r) => (
              <div key={r.id} className="px-gutter-xl py-gutter-md flex items-center justify-between">
                <span>
                  <span className="font-mono text-mono-xs me-2">{r.display_code}</span>
                  {r.name} ({r.email})
                </span>
                <StatusPill status={r.status === 'active' ? 'active' : 'pending'} label={r.status} />
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
