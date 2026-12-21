import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from '@brand-analytics/shared';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Card, ToastProvider } from './components/ui';
import { OperatorLayout } from './layouts/OperatorLayout';
import { PartnerLayout } from './layouts/PartnerLayout';
import { PlatformLayout } from './layouts/PlatformLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { LoginPage } from './pages/LoginPage';
import { AuthProvider, useAuth } from './stores/useAuth';
import { DirectionProvider } from './stores/useDirection';
import { RangeProvider } from './stores/useRange';
import { TenantProvider, useTenant } from './stores/useTenant';
import { ThemeProvider } from './stores/useTheme';

const AcceptInvitePage = lazy(() => import('./pages/AcceptInvitePage').then((m) => ({ default: m.AcceptInvitePage })));
const AutomationsPage = lazy(() => import('./pages/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const DevUiKitPage = lazy(() => import('./pages/DevUiKitPage').then((m) => ({ default: m.DevUiKitPage })));
const DomainsPage = lazy(() => import('./pages/DomainsPage').then((m) => ({ default: m.DomainsPage })));
const FinancePage = lazy(() => import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const NetworksPage = lazy(() => import('./pages/NetworksPage').then((m) => ({ default: m.NetworksPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const OfferFormPage = lazy(() => import('./pages/OfferFormPage').then((m) => ({ default: m.OfferFormPage })));
const OffersPage = lazy(() => import('./pages/OffersPage').then((m) => ({ default: m.OffersPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const PartnerHomePage = lazy(() => import('./pages/PartnerHomePage').then((m) => ({ default: m.PartnerHomePage })));
const PartnerOffersPage = lazy(() => import('./pages/PartnerOffersPage').then((m) => ({ default: m.PartnerOffersPage })));
const PartnerPaymentsPage = lazy(() => import('./pages/PartnerPaymentsPage').then((m) => ({ default: m.PartnerPaymentsPage })));
const PartnerProfilePage = lazy(() => import('./pages/PartnerProfilePage').then((m) => ({ default: m.PartnerProfilePage })));
const PartnerReportsPage = lazy(() => import('./pages/PartnerReportsPage').then((m) => ({ default: m.PartnerReportsPage })));
const PartnerSubPublishersPage = lazy(() => import('./pages/PartnerSubPublishersPage').then((m) => ({ default: m.PartnerSubPublishersPage })));
const PlatformAnalyticsPage = lazy(() => import('./pages/PlatformAnalyticsPage').then((m) => ({ default: m.PlatformAnalyticsPage })));
const PlatformInvoicesPage = lazy(() => import('./pages/PlatformInvoicesPage').then((m) => ({ default: m.PlatformInvoicesPage })));
const PlatformOperatorDetailPage = lazy(() => import('./pages/PlatformOperatorDetailPage').then((m) => ({ default: m.PlatformOperatorDetailPage })));
const PlatformOperatorsPage = lazy(() => import('./pages/PlatformOperatorsPage').then((m) => ({ default: m.PlatformOperatorsPage })));
const PlatformPlansPage = lazy(() => import('./pages/PlatformPlansPage').then((m) => ({ default: m.PlatformPlansPage })));
const PublisherProfilePage = lazy(() => import('./pages/PublisherProfilePage').then((m) => ({ default: m.PublisherProfilePage })));
const PublisherSignupPage = lazy(() => import('./pages/PublisherSignupPage').then((m) => ({ default: m.PublisherSignupPage })));
const PublishersPage = lazy(() => import('./pages/PublishersPage').then((m) => ({ default: m.PublishersPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const TrafficHubPage = lazy(() => import('./pages/TrafficHubPage').then((m) => ({ default: m.TrafficHubPage })));

function RequireRole({
  roles,
  children,
}: {
  roles: readonly Role[];
  children: React.ReactNode;
}) {
  const { user, loading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-surface-variant font-body text-body-sm">
        Verifying session…
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    const returnUrl = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?returnUrl=${returnUrl}`} replace />;
  }

  if (!roles.includes(user.role)) {
    const homePath =
      user.role === 'platform_owner'
        ? '/platform/operators'
        : user.role === 'publisher' || user.role === 'sub_publisher'
          ? '/partner'
          : '/app';
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-md w-full space-y-3">
          <h1 className="font-headline text-headline-md">Permission denied</h1>
          <p className="text-body-sm text-surface-variant">
            Your role ({user.role}) does not have access to this page.
          </p>
          <Link to={homePath} className="inline-block text-label-md text-primary hover:underline">
            Return to your portal
          </Link>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}

function AppRoutes() {
  const { mode } = useTenant();
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/apply" element={<PublisherSignupPage />} />
        <Route path="/forgot" element={<ForgotPasswordPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />
      </Route>

      <Route path="/dev/ui-kit" element={<DevUiKitPage />} />

      <Route
        path="/app"
        element={
          <RequireRole roles={['owner', 'manager', 'finance']}>
            <OperatorLayout />
          </RequireRole>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="offers" element={<OffersPage />} />
        <Route path="offers/new" element={<OfferFormPage />} />
        <Route path="offers/:id/edit" element={<OfferFormPage />} />
        <Route path="networks" element={<NetworksPage />} />
        <Route path="domains" element={<DomainsPage />} />
        <Route path="publishers" element={<PublishersPage />} />
        <Route path="publishers/:id" element={<PublisherProfilePage />} />
        <Route path="traffic" element={<TrafficHubPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route
          path="finance"
          element={
            <RequireRole roles={['owner', 'finance']}>
              <FinancePage />
            </RequireRole>
          }
        />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="automations" element={<AutomationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      <Route
        path="/partner"
        element={
          <RequireRole roles={['publisher', 'sub_publisher']}>
            <PartnerLayout />
          </RequireRole>
        }
      >
        <Route index element={<PartnerHomePage />} />
        <Route path="offers" element={<PartnerOffersPage />} />
        <Route path="reports" element={<PartnerReportsPage />} />
        <Route
          path="sub-publishers"
          element={
            <RequireRole roles={['publisher']}>
              <PartnerSubPublishersPage />
            </RequireRole>
          }
        />
        <Route
          path="payments"
          element={
            <RequireRole roles={['publisher']}>
              <PartnerPaymentsPage />
            </RequireRole>
          }
        />
        <Route path="profile" element={<PartnerProfilePage />} />
      </Route>

      <Route
        path="/platform"
        element={
          mode === 'tenant' ? (
            <Navigate to="/app" replace />
          ) : (
            <RequireRole roles={['platform_owner']}>
              <PlatformLayout />
            </RequireRole>
          )
        }
      >
        <Route index element={<Navigate to="/platform/operators" replace />} />
        <Route path="operators" element={<PlatformOperatorsPage />} />
        <Route path="operators/:id" element={<PlatformOperatorDetailPage />} />
        <Route path="plans" element={<PlatformPlansPage />} />
        <Route path="invoices" element={<PlatformInvoicesPage />} />
        <Route path="analytics" element={<PlatformAnalyticsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <DirectionProvider>
          <RangeProvider>
            <TenantProvider>
              <AuthProvider>
                <ToastProvider>
                  <ErrorBoundary>
                    <Suspense
                      fallback={
                        <div className="min-h-screen flex items-center justify-center bg-background text-surface-variant text-body-sm">
                          Loading…
                        </div>
                      }
                    >
                      <AppRoutes />
                    </Suspense>
                  </ErrorBoundary>
                </ToastProvider>
              </AuthProvider>
            </TenantProvider>
          </RangeProvider>
        </DirectionProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
