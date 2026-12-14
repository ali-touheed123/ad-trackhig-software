import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { BrandMark } from '../components/BrandMark';
import { Button, Card } from '../components/ui';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/auth/forgot', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ email }),
      });
      setSent(true);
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

        <Card title="Reset your password" subtitle="We'll send a reset link if an account exists.">
          {sent ? (
            <div className="flex flex-col gap-gutter-md">
              <p className="font-body text-body-sm text-surface-variant">
                If an account matches <span className="font-mono text-mono-xs">{email}</span>, a
                password reset link has been queued.
              </p>
              <Link to="/login" className="font-label text-label-md text-primary hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface"
              />
              <Button type="submit" loading={submitting} className="w-full">
                Send reset link
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
