import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { Button, Card, useToast } from '../components/ui';

export function PartnerProfilePage() {
  const { refreshMe } = useAuth();
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [postbackUrl, setPostbackUrl] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void apiRequest<{
      profile: { name: string; email: string; default_postback_url: string } | null;
    }>('/partner/profile').then((res) => {
      if (res.profile) {
        setName(res.profile.name ?? '');
        setEmail(res.profile.email ?? '');
        setPostbackUrl(res.profile.default_postback_url ?? '');
      }
    });
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/partner/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          defaultPostbackUrl: postbackUrl,
          newPassword: newPassword.trim() ? newPassword : '',
        }),
      });
      setNewPassword('');
      await refreshMe();
      showToast({ message: 'Profile saved', tone: 'success' });
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Save failed', tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Account &amp; Postback</h1>
        <p className="font-body text-body-sm text-surface-variant">
          Update your name, global conversion postback URL, or password.
        </p>
      </div>

      <Card>
        <form onSubmit={handleSave} className="flex flex-col gap-gutter-md">
          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
          </div>
          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">Email</label>
            <input
              type="email"
              disabled
              value={email}
              className="w-full rounded-md bg-surface-low border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm text-surface-variant"
            />
          </div>
          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">
              Global Postback URL <span className="text-surface-variant font-normal">(optional)</span>
            </label>
            <input
              type="url"
              placeholder="https://your-tracker.com/postback?cid={click_id}&payout={payout}"
              value={postbackUrl}
              onChange={(e) => setPostbackUrl(e.target.value)}
              className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm"
            />
          </div>
          <div>
            <label className="block text-label-md text-surface-on-surface mb-1">
              New Password <span className="text-surface-variant font-normal">(leave blank to keep current)</span>
            </label>
            <input
              type="password"
              minLength={8}
              placeholder="Minimum 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={saving}>Save changes</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
