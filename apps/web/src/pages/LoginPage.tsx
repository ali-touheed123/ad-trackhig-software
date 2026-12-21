import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { t } from '../lib/i18n';
import { useAuth } from '../stores/useAuth';
import { useDirection } from '../stores/useDirection';
import { useTenant } from '../stores/useTenant';
import { useTheme } from '../stores/useTheme';
import { BrandMark } from '../components/BrandMark';
import { Button, Icon } from '../components/ui';
import type { Role } from '@brand-analytics/shared';

function defaultHomeForRole(role: Role): string {
  if (role === 'platform_owner') return '/platform/operators';
  if (role === 'publisher' || role === 'sub_publisher') return '/partner';
  return '/app';
}

export function LoginPage() {
  const { theme, toggleTheme } = useTheme();
  const { dir, locale, toggleDirection } = useDirection();
  const { tenant } = useTenant();
  const { mfaPending, pendingEmail, login, verify2fa, cancel2fa } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const redirectAfterAuth = (role: Role) => {
    const returnUrl = searchParams.get('returnUrl');
    if (returnUrl && returnUrl.startsWith('/')) {
      navigate(returnUrl, { replace: true });
      return;
    }
    navigate(defaultHomeForRole(role), { replace: true });
  };

  const handleCredentialsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(email, password);
      if (!res.mfaRequired) {
        redirectAfterAuth(res.user.role);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const authed = await verify2fa(code);
      redirectAfterAuth(authed.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      <main className="lg:col-span-6 bg-surface flex flex-col justify-between p-gutter-2xl lg:p-section">
        <header className="flex items-center justify-between gap-gutter-md">
          <Link to="/login" className="flex items-center gap-gutter-sm rounded-md">
            {tenant?.logoUrl ? (
              <img src={tenant.logoUrl} alt={tenant.brandName} className="h-7 w-7 rounded object-cover" />
            ) : (
              <BrandMark />
            )}
            <span className="font-headline text-headline-md text-surface-on-surface tracking-tight">
              {tenant?.brandName ?? t('brand.name', locale)}
            </span>
          </Link>

          <div className="flex items-center gap-gutter-sm">
            <Button size="sm" variant="secondary" onClick={toggleDirection}>
              <span className="font-mono text-mono-xs uppercase">{dir}</span>
            </Button>
            <Button
              variant="icon"
              onClick={toggleTheme}
              aria-label={t('topbar.toggleDark', locale)}
              leftIcon={
                <Icon
                  name={theme === 'dark' ? 'light_mode' : 'dark_mode'}
                  className="text-headline-md"
                />
              }
            />
          </div>
        </header>

        <div className="w-full max-w-sm mx-auto my-auto py-section flex flex-col gap-gutter-xl">
          {!mfaPending ? (
            <section aria-label="Sign in" className="flex flex-col gap-gutter-xl">
              <div className="flex flex-col gap-gutter-xs">
                <h1 className="font-headline text-headline-lg text-surface-on-surface">
                  {tenant ? `Sign in to ${tenant.brandName}` : t('auth.signInTitle', locale)}
                </h1>
                <p className="font-body text-body-sm text-surface-variant">
                  {t('auth.signInSubtitle', locale)}
                </p>
              </div>

              <form onSubmit={handleCredentialsSubmit} className="flex flex-col gap-gutter-lg">
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="login-email" className="font-label text-label-md text-surface-on-surface">
                    {t('auth.workEmail', locale)}
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <label htmlFor="login-password" className="font-label text-label-md text-surface-on-surface">
                      {t('auth.password', locale)}
                    </label>
                    <Link to="/forgot" className="font-label text-label-sm text-primary hover:underline">
                      {t('auth.forgotPassword', locale)}
                    </Link>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="login-password"
                      type={showPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full rounded-md bg-surface border border-outline-variant ps-gutter-md pe-10 py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={showPw ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute end-2.5 text-surface-variant hover:text-surface-on-surface"
                    >
                      <Icon name={showPw ? 'visibility_off' : 'visibility'} className="text-headline-sm" />
                    </button>
                  </div>
                </div>

                {error && (
                  <p role="alert" className="font-body text-body-sm text-status-error-text">
                    {error}
                  </p>
                )}

                <Button type="submit" loading={submitting} className="w-full">
                  {t('auth.continue', locale)}
                </Button>
              </form>

              <p className="font-body text-body-sm text-surface-variant text-center">
                {t('auth.applyPublisherPrompt', locale)}{' '}
                <Link to="/apply" className="font-label text-label-sm text-primary hover:underline">
                  {t('auth.applyPublisherLink', locale)}
                </Link>
              </p>
            </section>
          ) : (
            <section aria-label="Two-factor authentication" className="flex flex-col gap-gutter-xl">
              <div className="flex flex-col gap-gutter-xs">
                <span className="inline-flex self-start items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-primary-container text-primary-on-container font-label text-label-sm">
                  <Icon name="verified_user" className="text-label-sm" />
                  <span>{t('auth.tfaBadge', locale)}</span>
                </span>
                <h1 className="font-headline text-headline-lg text-surface-on-surface">
                  {t('auth.tfaTitle', locale)}
                </h1>
                <p className="font-body text-body-sm text-surface-variant">
                  {t('auth.tfaSubtitle', locale)}{' '}
                  <span className="font-mono text-mono-xs text-surface-on-surface">
                    {pendingEmail || email}
                  </span>
                  .
                </p>
              </div>

              <form onSubmit={handleVerifySubmit} className="flex flex-col gap-gutter-lg">
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="tfa-code" className="font-label text-label-md text-surface-on-surface">
                    {t('auth.tfaCodeLabel', locale)}
                  </label>
                  <input
                    id="tfa-code"
                    type="text"
                    maxLength={12}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="000000 or XXXX-XXXX"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-mono text-headline-md text-surface-on-surface tracking-widest text-center tabular-nums focus:border-primary focus:outline-none"
                  />
                </div>

                {error && (
                  <p role="alert" className="font-body text-body-sm text-status-error-text">
                    {error}
                  </p>
                )}

                <div className="flex flex-col gap-gutter-sm">
                  <Button type="submit" loading={submitting} className="w-full">
                    {t('auth.verifyAndSignIn', locale)}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    onClick={cancel2fa}
                  >
                    {t('auth.backToCredentials', locale)}
                  </Button>
                </div>
              </form>
            </section>
          )}
        </div>

        <footer className="flex items-center justify-between gap-gutter-md text-surface-variant">
          <span className="font-body text-body-sm">partners.brand.io</span>
          <span className="font-mono text-mono-xs tabular-nums">TLS 1.3 · SOC 2</span>
        </footer>
      </main>

      <aside
        aria-label="Platform preview"
        className="hidden lg:flex lg:col-span-6 bg-surface-low border-s border-outline-variant p-section flex-col justify-center"
      >
        <div className="max-w-lg mx-auto w-full flex flex-col gap-gutter-xl">
          <div className="flex flex-col gap-gutter-sm">
            <span className="inline-flex self-start items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full bg-status-active-bg text-status-active-text font-label text-label-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              <span>Tracker online</span>
            </span>
            <h2 className="font-headline text-headline-lg text-surface-on-surface text-balance">
              Real-time attribution and payout control in one workspace
            </h2>
            <p className="font-body text-body-sm text-surface-variant">
              Monitor clicks, conversion queues, cap rules, and publisher balances across US
              insurance and lead-generation offers.
            </p>
          </div>
          <div className="bg-surface border border-outline-variant rounded p-gutter-xl flex flex-col gap-gutter-lg shadow-card">
            <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-md">
              <span className="font-label text-label-md text-surface-on-surface">Network pulse</span>
              <span className="font-mono text-mono-xs text-surface-variant tabular-nums">UTC</span>
            </div>
            <div className="grid grid-cols-3 gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-surface-variant">Revenue</span>
                <span className="font-headline text-headline-md text-surface-on-surface tabular-nums">--</span>
              </div>
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-surface-variant">Conv. rate</span>
                <span className="font-headline text-headline-md text-surface-on-surface tabular-nums">--</span>
              </div>
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-surface-variant">Postbacks</span>
                <span className="font-headline text-headline-md text-status-active-text tabular-nums">--</span>
              </div>
            </div>
            <div className="flex items-end gap-gutter-xs h-16 pt-gutter-sm border-t border-outline-variant" aria-hidden="true">
              <div className="flex-1 bg-primary-container rounded-sm h-6" />
              <div className="flex-1 bg-primary-container rounded-sm h-9" />
              <div className="flex-1 bg-primary-container rounded-sm h-8" />
              <div className="flex-1 bg-primary-container rounded-sm h-11" />
              <div className="flex-1 bg-primary-container rounded-sm h-10" />
              <div className="flex-1 bg-primary-container rounded-sm h-12" />
              <div className="flex-1 bg-primary rounded-sm h-14" />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
