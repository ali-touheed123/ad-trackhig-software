import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../stores/useAuth';
import { Button, Card, StatusPill, useToast } from '../components/ui';

interface SessionRow {
  id: string;
  ip: string;
  browser: string;
  device: string;
  os: string;
  last_activity_at: string;
  current: boolean;
}

export function SettingsSecurityPage() {
  const { user, refreshMe } = useAuth();
  const { showToast } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [enrollData, setEnrollData] = useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const loadSessions = async () => {
    try {
      const res = await apiRequest<{ data: SessionRow[] }>('/auth/sessions');
      setSessions(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      showToast({ message: 'Password updated', tone: 'success' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Password update failed',
        tone: 'error',
      });
    }
  };

  const handleStart2fa = async () => {
    try {
      const res = await apiRequest<{ factorId: string; qrCode: string; secret: string }>(
        '/auth/2fa/enable',
        { method: 'POST', body: JSON.stringify({}) },
      );
      setEnrollData(res);
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Unable to start 2FA setup',
        tone: 'error',
      });
    }
  };

  const handleVerify2fa = async () => {
    if (!enrollData) return;
    try {
      const res = await apiRequest<{ backupCodes: string[] }>('/auth/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ factorId: enrollData.factorId, code: totpCode }),
      });
      setBackupCodes(res.backupCodes);
      setEnrollData(null);
      setTotpCode('');
      await refreshMe();
      showToast({ message: 'Two-factor authentication enabled', tone: 'success' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Verification failed',
        tone: 'error',
      });
    }
  };

  const handleDisable2fa = async () => {
    try {
      await apiRequest('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({}) });
      setBackupCodes(null);
      await refreshMe();
      showToast({ message: 'Two-factor authentication disabled', tone: 'info' });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Failed to disable 2FA',
        tone: 'error',
      });
    }
  };

  const handleRevokeSession = async (id: string) => {
    await apiRequest(`/auth/sessions/${id}`, { method: 'DELETE' });
    await loadSessions();
    showToast({ message: 'Session revoked', tone: 'info' });
  };

  const handleLogoutOthers = async () => {
    await apiRequest('/auth/sessions', { method: 'DELETE' });
    await loadSessions();
    showToast({ message: 'Signed out of other devices', tone: 'info' });
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      <div>
        <h1 className="font-headline text-headline-lg text-surface-on-surface">Security</h1>
        <p className="font-body text-body-sm text-surface-variant mt-1">
          Manage your password, two-factor authentication, and active browser sessions.
        </p>
      </div>

      {/* Two-Factor Authentication */}
      <Card
        title="Two-factor authentication"
        subtitle="Require a 6-digit TOTP code from an authenticator app on sign-in."
        action={<StatusPill status={user?.totpEnabled ? 'active' : 'paused'} label={user?.totpEnabled ? 'Enabled' : 'Disabled'} />}
      >
        {!user?.totpEnabled && !enrollData && (
          <Button onClick={handleStart2fa}>Enable 2FA</Button>
        )}

        {enrollData && (
          <div className="flex flex-wrap items-center gap-gutter-xl">
            <img
              src={enrollData.qrCode}
              alt="2FA QR Code"
              className="w-28 h-28 p-2 rounded-md bg-white border border-outline-variant"
            />
            <div className="flex flex-col gap-gutter-sm">
              <div className="font-body text-body-sm text-surface-variant">
                Manual setup key:{' '}
                <code className="font-mono text-mono-xs text-surface-on-surface">
                  {enrollData.secret}
                </code>
              </div>
              <div className="flex items-center gap-gutter-sm">
                <input
                  type="text"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code"
                  className="w-32 rounded-md bg-surface text-surface-on-surface border border-outline-variant px-gutter-md py-1.5 font-mono text-mono-sm tabular-nums"
                />
                <Button onClick={handleVerify2fa}>Verify code</Button>
              </div>
            </div>
          </div>
        )}

        {backupCodes && (
          <div className="mt-gutter-md p-gutter-md rounded-md bg-surface-low border border-outline-variant">
            <p className="font-label text-label-md text-surface-on-surface mb-2">
              Save these one-time backup codes in a safe place:
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-mono-xs">
              {backupCodes.map((c) => (
                <code key={c} className="px-2 py-1 rounded-sm bg-surface border border-outline-variant text-center">
                  {c}
                </code>
              ))}
            </div>
          </div>
        )}

        {user?.totpEnabled && (
          <Button variant="danger" onClick={handleDisable2fa}>
            Disable 2FA
          </Button>
        )}
      </Card>

      {/* Change Password */}
      <Card title="Change password">
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md max-w-xl">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="rounded-md bg-surface text-surface-on-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="rounded-md bg-surface text-surface-on-surface border border-outline-variant px-gutter-md py-1.5 font-body text-body-sm"
          />
          <div className="sm:col-span-2">
            <Button type="submit">Update password</Button>
          </div>
        </form>
      </Card>

      {/* Active Browser Sessions */}
      <Card
        title="Active browser sessions"
        action={
          <Button size="sm" variant="secondary" onClick={handleLogoutOthers}>
            Logout other devices
          </Button>
        }
        padded={false}
      >
        <div className="divide-y divide-outline-variant">
          {sessions.length === 0 ? (
            <div className="p-gutter-xl font-body text-body-sm text-surface-variant">
              No active sessions recorded.
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="px-gutter-xl py-gutter-md flex items-center justify-between gap-gutter-md"
              >
                <div>
                  <div className="font-label text-label-md text-surface-on-surface">
                    {s.browser} · {s.os} ({s.device})
                  </div>
                  <div className="font-mono text-mono-xs text-surface-variant tabular-nums">
                    {s.ip || '127.0.0.1'} · {new Date(s.last_activity_at).toLocaleString()}
                  </div>
                </div>
                {s.current ? (
                  <StatusPill status="active" label="Current" />
                ) : (
                  <Button size="sm" variant="danger" onClick={() => handleRevokeSession(s.id)}>
                    Revoke
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
