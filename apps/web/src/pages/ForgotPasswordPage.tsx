import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { BrandMark } from '../components/BrandMark';
import { Button, Card, useToast } from '../components/ui';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSendCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/auth/forgot', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ email }),
      });
      setStep('code');
      showToast({ message: 'Verification code sent if the account exists', tone: 'info' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/auth/reset-with-code', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({ email, code: code.trim(), newPassword }),
      });
      showToast({ message: 'Password updated! Please sign in.', tone: 'success' });
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired verification code');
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

        <Card
          title="Reset your password"
          subtitle={
            step === 'email'
              ? 'Enter your email and we will send a verification code.'
              : `Enter the verification code sent to ${email} and choose a new password.`
          }
        >
          {error && (
            <div className="mb-3 rounded-md bg-red-500/10 border border-red-500/30 px-3 py-2 text-body-sm text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {step === 'email' ? (
            <form key="step-email" onSubmit={handleSendCode} className="flex flex-col gap-gutter-md">
              <div>
                <label className="block text-label-md text-surface-on-surface mb-1">Email address</label>
                <input
                  key="reset-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface"
                />
              </div>
              <Button type="submit" loading={submitting} className="w-full">
                Send verification code
              </Button>
              <Link to="/login" className="text-center font-label text-label-md text-primary hover:underline">
                Back to sign in
              </Link>
            </form>
          ) : (
            <form key="step-code" onSubmit={handleReset} autoComplete="off" className="flex flex-col gap-gutter-md">
              <div>
                <label className="block text-label-md text-surface-on-surface mb-1">Verification code</label>
                <input
                  key="otp-code"
                  name="otp_code"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="12345678"
                  className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-mono text-body-sm text-surface-on-surface tracking-widest"
                />
              </div>
              <div>
                <label className="block text-label-md text-surface-on-surface mb-1">New password</label>
                <input
                  key="new-password"
                  name="new_password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface"
                />
              </div>
              <div>
                <label className="block text-label-md text-surface-on-surface mb-1">Confirm new password</label>
                <input
                  key="confirm-password"
                  name="confirm_password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface"
                />
              </div>
              <Button type="submit" loading={submitting} className="w-full">
                Verify code &amp; reset password
              </Button>
              <div className="flex items-center justify-between text-label-md">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError(null);
                  }}
                  className="text-primary hover:underline"
                >
                  Change email / resend
                </button>
                <Link to="/login" className="text-primary hover:underline">
                  Back to sign in
                </Link>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
