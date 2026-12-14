import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { cn } from '../lib/cn';
import { t } from '../lib/i18n';
import { useAuth } from '../stores/useAuth';
import { useDirection } from '../stores/useDirection';
import { useTheme } from '../stores/useTheme';
import { BrandMark } from '../components/BrandMark';
import { Badge, Button, Icon } from '../components/ui';

const PLATFORM_NAV = [
  { to: '/platform/operators', key: 'nav.platform.operators', icon: 'domain' },
  { to: '/platform/plans', key: 'nav.platform.plans', icon: 'workspace_premium' },
  { to: '/platform/invoices', key: 'nav.platform.invoices', icon: 'receipt_long' },
];

export function PlatformLayout() {
  const { theme, toggleTheme } = useTheme();
  const { dir, locale, toggleDirection } = useDirection();
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex w-full bg-background">
      <aside className="w-[232px] shrink-0 min-h-screen bg-surface border-e border-outline-variant flex flex-col justify-between">
        <div>
          <div className="h-14 px-gutter-lg flex items-center justify-between border-b border-outline-variant">
            <NavLink to="/platform/operators" className="flex items-center gap-gutter-sm">
              <BrandMark />
              <span className="font-headline text-headline-md text-surface-on-surface">
                {t('brand.name', locale)}
              </span>
            </NavLink>
            <Badge tone="violet">Owner</Badge>
          </div>

          <nav aria-label="Platform navigation" className="p-gutter-md flex flex-col gap-gutter-xs">
            {PLATFORM_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-gutter-md px-gutter-md py-gutter-sm rounded-md transition-colors duration-state',
                    isActive
                      ? 'bg-primary-container text-primary-on-container'
                      : 'text-surface-variant hover:bg-surface-container hover:text-surface-on-surface',
                  )
                }
              >
                <Icon name={item.icon} className="text-headline-md" />
                <span className="font-label text-label-lg">{t(item.key, locale)}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="p-gutter-md border-t border-outline-variant flex items-center justify-between">
          <Button size="sm" variant="secondary" onClick={toggleDirection}>
            <span className="font-mono text-mono-xs uppercase">{dir}</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            {t('topbar.signOut', locale)}
          </Button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 w-full flex flex-col">
        <header className="w-full h-14 sticky top-0 z-20 bg-surface/80 backdrop-blur-md border-b border-outline-variant px-gutter-2xl flex items-center justify-end gap-gutter-sm">
          <Button
            variant="icon"
            onClick={toggleTheme}
            aria-label={t('topbar.toggleDark', locale)}
            title={t('topbar.toggleDark', locale)}
            leftIcon={<Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} className="text-headline-md" />}
          />
        </header>
        <main className="flex-1 w-full p-gutter-2xl">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
