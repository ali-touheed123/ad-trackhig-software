import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { apiRequest } from '../lib/api';
import { useTenant } from '../stores/useTenant';
import { useTheme } from '../stores/useTheme';
import { BrandMark } from '../components/BrandMark';
import { Badge, Button, Icon, StatusPill } from '../components/ui';

const TRAFFIC_SOURCES = ['Search', 'Social', 'Native', 'YouTube', 'Email'] as const;
const VOLUME_OPTIONS = [
  '10,000 – 50,000 clicks / mo',
  '50,000 – 250,000 clicks / mo',
  '250,000+ clicks / mo',
];

const formSchema = z.object({
  name: z.string().min(2, 'Full name is required'),
  company: z.string().min(2, 'Company name is required'),
  email: z.string().email('Enter a valid work email'),
  website: z.string().url('Enter a valid URL (https://...)').optional().or(z.literal('')),
  trafficSources: z.array(z.string()).min(1, 'Select at least one traffic source'),
  estimatedMonthlyClicks: z.string().min(1),
});

export function PublisherSignupPage() {
  const { theme, toggleTheme } = useTheme();
  const { tenant } = useTenant();
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [sources, setSources] = useState<string[]>(['Search']);
  const [volume, setVolume] = useState(VOLUME_OPTIONS[1]);
  const [honeypot, setHoneypot] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [applicationCode, setApplicationCode] = useState<string | null>(null);

  const toggleSource = (src: string) => {
    setSources((prev) =>
      prev.includes(src) ? prev.filter((item) => item !== src) : [...prev, src],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = formSchema.safeParse({
      name,
      company,
      email,
      website,
      trafficSources: sources,
      estimatedMonthlyClicks: volume,
    });
    if (!parsed.success) {
      setError(parsed.error.errors[0]?.message ?? 'Please check your form fields');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ applicationCode: string }>('/public/applications', {
        method: 'POST',
        skipAuthRedirect: true,
        body: JSON.stringify({
          ...parsed.data,
          website_hp: honeypot,
        }),
      });
      setApplicationCode(res.applicationCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit application');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between p-gutter-2xl bg-background">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-gutter-md">
        <Link to="/login" className="flex items-center gap-gutter-sm">
          {tenant?.logoUrl ? (
            <img src={tenant.logoUrl} alt={tenant.brandName} className="h-7 w-7 rounded object-cover" />
          ) : (
            <BrandMark />
          )}
          <span className="font-headline text-headline-md text-surface-on-surface tracking-tight">
            {tenant?.brandName ?? 'Brand'}
          </span>
          <Badge tone="primary">Partner Program</Badge>
        </Link>

        <Button
          variant="icon"
          onClick={toggleTheme}
          aria-label="Toggle dark mode"
          leftIcon={
            <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-headline-md" />
          }
        />
      </header>

      <main className="w-full max-w-lg mx-auto my-gutter-2xl">
        {!applicationCode ? (
          <article className="bg-surface border border-outline-variant rounded overflow-hidden flex flex-col shadow-card">
            <header className="px-gutter-2xl pt-gutter-2xl pb-gutter-lg border-b border-outline-variant flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-headline-lg text-surface-on-surface">
                Apply as a publisher
              </h1>
              <p className="font-body text-body-sm text-surface-variant">
                Tell us about your traffic channels to get access to US insurance and lead-gen
                offers.
              </p>
            </header>

            <form onSubmit={handleSubmit} className="p-gutter-2xl flex flex-col gap-gutter-lg">
              {/* Honeypot field hidden from human users */}
              <input
                type="text"
                name="website_hp"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                className="hidden"
                aria-hidden="true"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="pub-name" className="font-label text-label-md text-surface-on-surface">
                    Full name
                  </label>
                  <input
                    id="pub-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jordan Vance"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="pub-company" className="font-label text-label-md text-surface-on-surface">
                    Company / Media brand
                  </label>
                  <input
                    id="pub-company"
                    type="text"
                    required
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Harborline Digital"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="pub-email" className="font-label text-label-md text-surface-on-surface">
                    Work email
                  </label>
                  <input
                    id="pub-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jordan@company.com"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="pub-website" className="font-label text-label-md text-surface-on-surface">
                    Website or portfolio
                  </label>
                  <input
                    id="pub-website"
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://example.com"
                    className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-mono text-mono-xs text-surface-on-surface focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-surface-on-surface">
                  Primary traffic sources
                </span>
                <div className="flex flex-wrap gap-gutter-sm">
                  {TRAFFIC_SOURCES.map((src) => (
                    <label
                      key={src}
                      className="inline-flex items-center gap-gutter-xs px-gutter-md py-1.5 rounded-md border border-outline-variant bg-surface-low cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={sources.includes(src)}
                        onChange={() => toggleSource(src)}
                        className="rounded-sm text-primary focus:ring-0"
                      />
                      <span className="font-body text-body-sm text-surface-on-surface">{src}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label htmlFor="pub-volume" className="font-label text-label-md text-surface-on-surface">
                  Estimated monthly clicks
                </label>
                <select
                  id="pub-volume"
                  value={volume}
                  onChange={(e) => setVolume(e.target.value)}
                  className="rounded-md bg-surface border border-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-surface-on-surface focus:border-primary focus:outline-none"
                >
                  {VOLUME_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {error && (
                <p role="alert" className="font-body text-body-sm text-status-error-text">
                  {error}
                </p>
              )}

              <Button type="submit" loading={submitting} className="w-full">
                Submit application
              </Button>
            </form>

            <footer className="px-gutter-2xl py-gutter-md bg-surface-low border-t border-outline-variant text-center">
              <span className="font-body text-body-sm text-surface-variant">
                Already approved?{' '}
                <Link to="/login" className="font-label text-label-sm text-primary hover:underline">
                  Sign in to Partner Portal
                </Link>
              </span>
            </footer>
          </article>
        ) : (
          <article className="bg-surface border border-outline-variant rounded p-gutter-2xl flex flex-col gap-gutter-lg shadow-card">
            <div className="flex items-center justify-between gap-gutter-md">
              <span className="w-10 h-10 rounded-full bg-status-pending-bg text-status-pending-text inline-flex items-center justify-center">
                <Icon name="hourglass_top" className="text-headline-md" />
              </span>
              <StatusPill status="pending" label="Awaiting approval" />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-headline text-headline-lg text-surface-on-surface">
                Application received
              </h1>
              <p className="font-body text-body-sm text-surface-variant">
                Thanks, <span className="font-label text-surface-on-surface">{name}</span>. Our
                partner compliance team is reviewing{' '}
                <span className="font-label text-surface-on-surface">{company}</span> and will email{' '}
                <span className="font-mono text-mono-xs text-surface-on-surface">{email}</span>{' '}
                within 24 hours.
              </p>
            </div>

            <dl className="p-gutter-lg rounded-md bg-surface-low border border-outline-variant flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <dt className="font-body text-body-sm text-surface-variant">Application ID</dt>
                <dd className="font-mono text-mono-xs text-surface-on-surface tabular-nums">
                  {applicationCode}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-gutter-sm">
                <dt className="font-body text-body-sm text-surface-variant">Review SLA</dt>
                <dd className="font-body text-body-sm text-surface-on-surface">
                  Within 1 business day
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between gap-gutter-md pt-gutter-sm">
              <Button variant="secondary" onClick={() => setApplicationCode(null)}>
                Edit application
              </Button>
              <Link to="/login" className="font-label text-label-md text-primary hover:underline">
                Return to sign in →
              </Link>
            </div>
          </article>
        )}
      </main>

      <footer className="max-w-5xl w-full mx-auto flex items-center justify-between gap-gutter-md text-surface-variant">
        <span className="font-body text-body-sm">
          Brand Partner Program · Net-15 &amp; Weekly ACH payouts
        </span>
        <span className="font-mono text-mono-xs">partners.brand.io</span>
      </footer>
    </div>
  );
}
