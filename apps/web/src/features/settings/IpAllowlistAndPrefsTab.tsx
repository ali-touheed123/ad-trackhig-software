import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import { useDirection } from '../../stores/useDirection';
import { Button, Card, useToast } from '../../components/ui';

interface AllowlistEntry {
  id: string;
  cidr: string;
  label: string | null;
  created_at: string;
}

export function IpAllowlistTab() {
  const { showToast } = useToast();
  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [currentIp, setCurrentIp] = useState('');
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');

  const load = async () => {
    try {
      const res = await apiRequest<{ data: AllowlistEntry[]; currentIp: string }>('/settings/ip-allowlist');
      setEntries(res.data);
      setCurrentIp(res.currentIp);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const submitAdd = async (confirmLockout = false) => {
    try {
      await apiRequest('/settings/ip-allowlist', {
        method: 'POST',
        body: JSON.stringify({ cidr, label, confirmLockout }),
      });
      setCidr('');
      setLabel('');
      showToast({ message: 'IP allowlist updated', tone: 'success' });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add IP';
      if (msg.includes('not covered by the allowlist') && window.confirm(`${msg}\n\nProceed anyway?`)) {
        await submitAdd(true);
        return;
      }
      showToast({ message: msg, tone: 'error' });
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    await submitAdd(false);
  };

  const handleRemove = async (id: string) => {
    await apiRequest(`/settings/ip-allowlist/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <Card>
      <h2 className="font-headline text-headline-md mb-1">Operator Panel IP Allowlist</h2>
      <p className="text-body-sm text-surface-variant mb-4">
        Restrict operator panel access to specific IPs or CIDR ranges (does not affect tracking links). Your current IP is{' '}
        <span className="font-mono font-semibold">{currentIp || '...'}</span>. When empty, all IPs are permitted.
      </p>

      <form onSubmit={handleAdd} className="flex flex-wrap gap-3 mb-5">
        <input
          type="text"
          required
          placeholder="CIDR or IP (e.g. 203.0.113.0/24)"
          value={cidr}
          onChange={(e) => setCidr(e.target.value)}
          className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 font-mono text-mono-sm"
        />
        <input
          type="text"
          placeholder="Label (e.g. Office VPN)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
        />
        <Button type="submit">Add allowed IP</Button>
      </form>

      <div className="divide-y divide-outline-variant">
        {entries.length === 0 ? (
          <p className="text-body-sm text-surface-variant py-3">
            No allowlist restrictions active.
          </p>
        ) : (
          entries.map((e) => (
            <div key={e.id} className="py-2.5 flex items-center justify-between text-body-sm">
              <div>
                <span className="font-mono text-mono-sm me-3">{e.cidr}</span>
                <span className="text-surface-variant">{e.label ?? 'Allowed network'}</span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void handleRemove(e.id)}>
                Remove
              </Button>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export function LanguageTimezoneTab() {
  const { showToast } = useToast();
  const { setDirection } = useDirection();
  const [defaultTimezone, setDefaultTimezone] = useState('America/New_York');
  const [currency, setCurrency] = useState('USD');
  const [defaultLanguage, setDefaultLanguage] = useState<'en' | 'ur'>('en');
  const [currencyLocked, setCurrencyLocked] = useState(false);

  const load = async () => {
    try {
      const res = await apiRequest<{
        preferences: {
          currency: string;
          defaultTimezone: string;
          defaultLanguage: 'en' | 'ur';
          currencyLocked: boolean;
        };
      }>('/settings/preferences');
      setCurrency(res.preferences.currency);
      setDefaultTimezone(res.preferences.defaultTimezone);
      setDefaultLanguage(res.preferences.defaultLanguage);
      setCurrencyLocked(res.preferences.currencyLocked);
      setDirection(res.preferences.defaultLanguage === 'ur' ? 'rtl' : 'ltr');
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, string> = {
        defaultTimezone,
        defaultLanguage,
      };
      if (!currencyLocked) payload.currency = currency;

      await apiRequest('/settings/preferences', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setDirection(defaultLanguage === 'ur' ? 'rtl' : 'ltr');
      showToast({ message: 'Language & timezone preferences saved', tone: 'success' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to save preferences',
        tone: 'error',
      });
    }
  };

  return (
    <Card>
      <h2 className="font-headline text-headline-md mb-1">Language, Currency & Timezone</h2>
      <p className="text-body-sm text-surface-variant mb-4">
        Configure workspace display timezone, reporting currency, and interface language (Urdu activates RTL layout).
      </p>

      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label className="block text-label-md mb-1" htmlFor="pref-language">
            Language
          </label>
          <select
            id="pref-language"
            value={defaultLanguage}
            onChange={(e) => setDefaultLanguage(e.target.value as 'en' | 'ur')}
            className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          >
            <option value="en">English (LTR)</option>
            <option value="ur">اردو — Urdu (RTL)</option>
          </select>
        </div>

        <div>
          <label className="block text-label-md mb-1" htmlFor="pref-timezone">
            Default timezone
          </label>
          <select
            id="pref-timezone"
            value={defaultTimezone}
            onChange={(e) => setDefaultTimezone(e.target.value)}
            className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm"
          >
            <option value="America/New_York">America/New_York (EST/EDT)</option>
            <option value="UTC">UTC</option>
            <option value="Asia/Karachi">Asia/Karachi (PKT)</option>
            <option value="Europe/London">Europe/London (GMT/BST)</option>
            <option value="Asia/Dubai">Asia/Dubai (GST)</option>
          </select>
        </div>

        <div>
          <label className="block text-label-md mb-1" htmlFor="pref-currency">
            Default currency
          </label>
          <select
            id="pref-currency"
            disabled={currencyLocked}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full rounded-md border border-outline-variant bg-surface text-surface-on-surface px-3 py-2 text-body-sm disabled:opacity-60"
          >
            <option value="USD">USD — US Dollar</option>
            <option value="PKR">PKR — Pakistani Rupee</option>
            <option value="EUR">EUR — Euro</option>
            <option value="GBP">GBP — British Pound</option>
          </select>
          {currencyLocked && (
            <p className="text-xs text-surface-variant mt-1">
              Currency is locked because ledger entries already exist for this account.
            </p>
          )}
        </div>

        <Button type="submit">Save preferences</Button>
      </form>
    </Card>
  );
}
