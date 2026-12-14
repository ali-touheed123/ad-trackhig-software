import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { BrandMark } from '../components/BrandMark';
import { Button, Card } from '../components/ui';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/auth/accept-invite', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ token, password }),
      });
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invite');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-gutter-2xl bg-background">
      <div className="w-full max-w-md flex flex-col gap-gutter-xl">
        <Link to="/login" className="flex items-center gap-gutter-sm self-center">
          <BrandMark />
          <span className="font-headline text-headline-md text-surface-on-surface">Brand</span>
        </Link>

        <Card title="Activate your account" subtitle="Choose a password to complete setup.">
          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface"
            />
            {error && (
              <p role="alert" className="font-body text-body-sm text-status-error-text">
                {error}
              </p>
            )}
            <Button type="submit" loading={submitting} className="w-full" disabled={!token}>
              Set password &amp; activate
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
