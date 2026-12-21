import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, apiRequest } from '../lib/api';

export interface PublicTenant {
  id: string;
  name: string;
  brandName: string;
  logoUrl: string | null;
  accentColor: string;
  subdomain: string;
  status: 'trial' | 'active' | 'suspended';
}

interface TenantContextValue {
  loading: boolean;
  mode: 'main' | 'tenant';
  rootDomain: string;
  tenant: PublicTenant | null;
  unavailableReason: 'not_found' | 'suspended' | null;
}

const TenantContext = createContext<TenantContextValue>({
  loading: true,
  mode: 'main',
  rootDomain: 'hadicpanetwork.com',
  tenant: null,
  unavailableReason: null,
});

export function TenantProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<TenantContextValue>({
    loading: true,
    mode: 'main',
    rootDomain: 'hadicpanetwork.com',
    tenant: null,
    unavailableReason: null,
  });

  useEffect(() => {
    let active = true;
    void apiRequest<{
      mode: 'main' | 'tenant';
      rootDomain: string;
      tenant: PublicTenant | null;
    }>('/public/tenant-context', { skipAuthRedirect: true })
      .then((res) => {
        if (!active) return;
        const t = res.tenant;
        if (t?.accentColor) {
          document.documentElement.style.setProperty('--color-primary', t.accentColor);
        }
        if (t?.brandName) {
          document.title = `${t.brandName} — Performance Tracking`;
        }
        setState({
          loading: false,
          mode: res.mode,
          rootDomain: res.rootDomain,
          tenant: t,
          unavailableReason: t?.status === 'suspended' ? 'suspended' : null,
        });
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) {
          setState({
            loading: false,
            mode: 'tenant',
            rootDomain: 'hadicpanetwork.com',
            tenant: null,
            unavailableReason: 'not_found',
          });
          return;
        }
        setState((prev) => ({ ...prev, loading: false }));
      });
    return () => {
      active = false;
    };
  }, []);

  if (state.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-surface-variant font-body text-body-sm">
        Loading workspace…
      </div>
    );
  }

  if (state.mode === 'tenant' && state.unavailableReason === 'not_found') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-md w-full rounded-lg border border-outline-variant bg-surface p-6 text-center space-y-3">
          <h1 className="font-headline text-headline-lg text-surface-on-surface">
            Workspace Not Found
          </h1>
          <p className="font-body text-body-sm text-surface-variant">
            This agency subdomain does not exist or has been disabled by the platform administrator.
          </p>
          <a
            href={`https://www.${state.rootDomain}/login`}
            className="inline-block rounded-md bg-primary px-4 py-2 font-label text-label-md text-primary-foreground"
          >
            Go to main platform
          </a>
        </div>
      </div>
    );
  }

  if (state.mode === 'tenant' && state.unavailableReason === 'suspended') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-md w-full rounded-lg border border-outline-variant bg-surface p-6 text-center space-y-3">
          <h1 className="font-headline text-headline-lg text-surface-on-surface">
            Workspace Suspended
          </h1>
          <p className="font-body text-body-sm text-surface-variant">
            Access to <strong>{state.tenant?.brandName ?? 'this workspace'}</strong> is currently suspended. Please contact your administrator or platform support.
          </p>
        </div>
      </div>
    );
  }

  return <TenantContext.Provider value={state}>{children}</TenantContext.Provider>;
}

export function useTenant() {
  return useContext(TenantContext);
}
