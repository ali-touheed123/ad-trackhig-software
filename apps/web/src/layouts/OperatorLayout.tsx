import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { cn } from '../lib/cn';
import { t } from '../lib/i18n';
import { useAuth } from '../stores/useAuth';
import { useDirection } from '../stores/useDirection';
import { useRange } from '../stores/useRange';
import { useTheme } from '../stores/useTheme';
import { BrandMark } from '../components/BrandMark';
import { ImpersonationBanner } from '../components/ImpersonationBanner';
import { CommandPalette, DateRangePicker, Icon, type CommandItem } from '../components/ui';

const NAV_ITEMS = [
  { to: '/app', key: 'nav.overview', icon: 'dashboard', end: true },
  { to: '/app/offers', key: 'nav.offers', icon: 'layers', end: false },
  { to: '/app/networks', key: 'nav.networks', icon: 'hub', end: false },
  { to: '/app/domains', key: 'nav.domains', icon: 'language', end: false },
  { to: '/app/publishers', key: 'nav.publishers', icon: 'group', end: false },
  { to: '/app/traffic', key: 'nav.traffic', icon: 'swap_calls', end: false },
  { to: '/app/reports', key: 'nav.reports', icon: 'bar_chart', end: false },
  { to: '/app/finance', key: 'nav.finance', icon: 'account_balance_wallet', end: false },
  { to: '/app/notifications', key: 'nav.notifications', icon: 'notifications', end: false },
  { to: '/app/settings', key: 'nav.settings', icon: 'settings', end: false },
];

export function OperatorLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { dir, locale, setDirection, toggleDirection } = useDirection();
  const range = useRange();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    void apiRequest<{
      brand: { accentColor?: string; defaultLanguage?: 'en' | 'ur' };
    }>('/settings/brand')
      .then((res) => {
        if (res.brand.accentColor) {
          document.documentElement.style.setProperty('--color-primary', res.brand.accentColor);
        }
        if (res.brand.defaultLanguage) {
          setDirection(res.brand.defaultLanguage === 'ur' ? 'rtl' : 'ltr');
        }
      })
      .catch(() => {
        // ignore on initial load
      });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const commands: CommandItem[] = [
    ...NAV_ITEMS.map((item) => ({
      id: item.to,
      label: t(item.key, locale),
      group: 'Navigation',
      icon: item.icon,
      onSelect: () => navigate(item.to),
    })),
    {
      id: 'notifications',
      label: 'Notifications',
      group: 'Operations',
      icon: 'notifications',
      onSelect: () => navigate('/app/notifications'),
    },
    {
      id: 'automations',
      label: 'Automations',
      group: 'Operations',
      icon: 'bolt',
      onSelect: () => navigate('/app/automations'),
    },
    {
      id: 'dev-ui-kit',
      label: 'UI Kit Showcase (/dev/ui-kit)',
      group: 'Developer',
      icon: 'palette',
      onSelect: () => navigate('/dev/ui-kit'),
    },
  ];

  const initials = (user?.name || 'OP')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen flex w-full bg-gradient-to-br from-background via-background to-primary-container/30">
      {/* Collapsible Left Sidebar */}
      <aside
        className={cn(
          'hidden md:flex shrink-0 min-h-screen bg-gradient-to-b from-surface via-surface to-surface-low/80 border-e border-outline-variant flex-col justify-between transition-all duration-state',
          collapsed ? 'w-16' : 'w-[232px]',
        )}
      >
        <div>
          <div className="h-14 px-gutter-lg flex items-center justify-between border-b border-outline-variant">
            {!collapsed && (
              <NavLink to="/app" className="flex items-center gap-gutter-sm rounded-md">
                <BrandMark />
                <span className="font-headline text-headline-md text-surface-on-surface tracking-tight">
                  {t('brand.name', locale)}
                </span>
              </NavLink>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label="Toggle sidebar"
              title="Toggle sidebar"
              className="inline-flex items-center justify-center w-7 h-7 rounded-md text-surface-variant hover:bg-surface-container hover:text-surface-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Icon name="dock_to_left" className="text-headline-md" />
            </button>
          </div>

          <nav aria-label="Main navigation" className="p-gutter-md flex flex-col gap-gutter-xs">
            {NAV_ITEMS.filter(
              (item) => item.to !== '/app/finance' || user?.role === 'owner' || user?.role === 'finance',
            ).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded-md transition-colors duration-state',
                    collapsed && 'justify-center px-0',
                    isActive
                      ? 'bg-primary-container text-primary-on-container'
                      : 'text-surface-variant hover:bg-surface-container hover:text-surface-on-surface',
                  )
                }
              >
                <Icon name={item.icon} className="text-headline-md" />
                {!collapsed && <span className="font-label text-label-lg">{t(item.key, locale)}</span>}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Sidebar Footer: Tracker Health & RTL Toggle */}
        <div className="p-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
          {!collapsed && (
            <div className="flex items-center justify-between px-gutter-sm py-gutter-xs">
              <span className="flex items-center gap-gutter-sm">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-teal" />
                </span>
                <span className="font-body text-body-sm text-surface-variant">
                  {t('topbar.trackerOnline', locale)}
                </span>
              </span>
              <span className="font-mono text-mono-xs text-surface-variant tabular-nums">--ms</span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleDirection}
            className="flex items-center justify-between px-gutter-sm py-1.5 rounded-md text-surface-variant hover:bg-surface-container transition-colors duration-state"
          >
            {!collapsed && (
              <span className="font-body text-body-sm">{t('topbar.layoutDirection', locale)}</span>
            )}
            <span className="px-1.5 py-0.5 rounded-sm bg-surface-container font-mono text-mono-xs uppercase">
              {dir}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 w-full flex flex-col">
        <ImpersonationBanner />
        <header className="w-full h-14 sticky top-0 z-20 bg-surface/80 backdrop-blur-md border-b border-outline-variant/80 px-gutter-2xl flex items-center justify-between gap-gutter-lg">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="flex-1 max-w-md flex items-center justify-between gap-gutter-sm px-gutter-md py-1.5 rounded-md bg-surface-low border border-outline-variant text-surface-variant hover:border-primary transition-colors duration-state"
          >
            <span className="flex items-center gap-gutter-sm truncate">
              <Icon name="search" className="text-headline-md" />
              <span className="font-body text-body-sm truncate">
                {t('topbar.searchPlaceholder', locale)}
              </span>
            </span>
            <kbd className="shrink-0 px-1.5 py-0.5 rounded-sm bg-surface border border-outline-variant font-mono text-mono-xs">
              Ctrl K
            </kbd>
          </button>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            <DateRangePicker
              from={range.from}
              to={range.to}
              tz={range.tz}
              preset={range.preset}
              onPreset={range.setPreset}
              onCustom={range.setCustomRange}
              onTimezone={range.setTimezone}
            />

            <button
              type="button"
              onClick={() => navigate('/app/notifications')}
              aria-label={t('topbar.notifications', locale)}
              title={t('topbar.notifications', locale)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-outline-variant bg-surface text-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Icon name="notifications" className="text-headline-md" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('topbar.toggleDark', locale)}
              title={t('topbar.toggleDark', locale)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-outline-variant bg-surface text-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-headline-md" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex items-center gap-gutter-sm ps-gutter-xs pe-gutter-sm py-1 rounded-md hover:bg-surface-container"
              >
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary-container text-primary-on-container font-label text-label-sm">
                  {initials}
                </span>
                <span className="hidden lg:flex flex-col items-start">
                  <span className="font-label text-label-md text-surface-on-surface leading-none">
                    {user?.name ?? 'Operator'}
                  </span>
                  <span className="font-label text-label-sm text-surface-variant leading-tight capitalize">
                    {user?.role ?? 'owner'}
                  </span>
                </span>
              </button>
              {menuOpen && (
                <div className="absolute end-0 mt-1 w-44 bg-surface border border-outline-variant rounded-md shadow-popover p-1 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate('/dev/ui-kit');
                    }}
                    className="w-full text-start px-gutter-md py-1.5 rounded-sm font-body text-body-sm text-surface-on-surface hover:bg-surface-container"
                  >
                    UI Kit (/dev/ui-kit)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                      navigate('/login');
                    }}
                    className="w-full text-start px-gutter-md py-1.5 rounded-sm font-body text-body-sm text-status-error-text hover:bg-surface-container"
                  >
                    {t('topbar.signOut', locale)}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-gutter-2xl w-full">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} items={commands} />
    </div>
  );
}
