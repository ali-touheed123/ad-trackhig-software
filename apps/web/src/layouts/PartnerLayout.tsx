import { useCallback, useEffect, useState } from 'react';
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
import { Button, DateRangePicker, Drawer, Icon } from '../components/ui';

const PARTNER_NAV = [
  { to: '/partner', key: 'nav.partner.dashboard', icon: 'dashboard', end: true },
  { to: '/partner/offers', key: 'nav.partner.offers', icon: 'layers', end: false },
  { to: '/partner/sub-publishers', key: 'nav.partner.subPublishers', icon: 'group', end: false },
  { to: '/partner/reports', key: 'nav.partner.reports', icon: 'bar_chart', end: false },
  { to: '/partner/payments', key: 'nav.partner.payments', icon: 'payments', end: false },
  { to: '/partner/profile', key: 'nav.partner.profile', icon: 'person', end: false },
];

interface PartnerNotif {
  id: string;
  heading: string;
  body: string;
  read: boolean;
  created_at: string;
}

export function PartnerLayout() {
  const { theme, toggleTheme } = useTheme();
  const { dir, locale, toggleDirection } = useDirection();
  const range = useRange();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<PartnerNotif[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifs = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: PartnerNotif[]; unreadCount: number }>(
        '/partner/notifications',
        { skipAuthRedirect: true },
      );
      setNotifs(res.data);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadNotifs();
  }, [loadNotifs]);

  return (
    <div className="min-h-screen w-full flex flex-col bg-background">
      <ImpersonationBanner />
      <header className="w-full sticky top-0 z-20 h-14 bg-surface/85 backdrop-blur-md border-b border-outline-variant px-gutter-2xl flex items-center justify-between gap-gutter-lg">
        <div className="flex items-center gap-gutter-xl">
          <NavLink to="/partner" className="flex items-center gap-gutter-sm">
            <BrandMark />
            <span className="font-headline text-headline-md text-surface-on-surface">
              {t('brand.name', locale)}
            </span>
          </NavLink>

          <nav aria-label="Partner navigation" className="hidden md:flex items-center gap-1">
            {PARTNER_NAV.filter(
              (item) =>
                (item.to !== '/partner/payments' && item.to !== '/partner/sub-publishers') ||
                user?.role !== 'sub_publisher',
            ).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded-md font-label text-label-md transition-colors duration-state',
                    isActive
                      ? 'bg-primary-container text-primary-on-container'
                      : 'text-surface-variant hover:bg-surface-container hover:text-surface-on-surface',
                  )
                }
              >
                <Icon name={item.icon} className="text-headline-sm" />
                <span>{t(item.key, locale)}</span>
              </NavLink>
            ))}
          </nav>
        </div>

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
            onClick={() => setNotifOpen(true)}
            aria-label="Notifications"
            title="Notifications"
            className="relative inline-flex items-center justify-center w-8 h-8 rounded-md border border-outline-variant bg-surface text-surface-variant hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="notifications" className="text-headline-md" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -end-1 px-1 rounded-full bg-primary text-primary-foreground text-[10px] tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>
          <Button size="sm" variant="secondary" onClick={toggleDirection}>
            <span className="font-mono text-mono-xs uppercase">{dir}</span>
          </Button>
          <Button
            variant="icon"
            onClick={toggleTheme}
            aria-label={t('topbar.toggleDark', locale)}
            title={t('topbar.toggleDark', locale)}
            leftIcon={<Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-headline-md" />}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            {user?.name ?? t('topbar.signOut', locale)}
          </Button>
        </div>
      </header>

      <main className="flex-1 w-full p-gutter-md md:p-gutter-2xl">
        <Outlet />
      </main>

      <Drawer open={notifOpen} onClose={() => setNotifOpen(false)} title="Notifications">
        <div className="divide-y divide-outline-variant">
          {notifs.length === 0 ? (
            <p className="font-body text-body-sm text-surface-variant">No notifications.</p>
          ) : (
            notifs.map((n) => (
              <div key={n.id} className="py-gutter-md flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-surface-on-surface">{n.heading}</span>
                  {!n.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await apiRequest(`/partner/notifications/${n.id}/read`, {
                          method: 'POST',
                          body: JSON.stringify({}),
                        });
                        await loadNotifs();
                      }}
                    >
                      Mark read
                    </Button>
                  )}
                </div>
                <p className="font-body text-body-sm text-surface-variant">{n.body}</p>
              </div>
            ))
          )}
        </div>
      </Drawer>
    </div>
  );
}
