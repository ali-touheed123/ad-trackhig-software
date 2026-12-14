import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Role } from '@brand-analytics/shared';
import { apiRequest, getStoredToken, setStoredAuth } from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  accountId: string | null;
  publisherId: string | null;
  totpEnabled: boolean;
}

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  sessionId: string | null;
  mfaRequired: boolean;
  user: AuthUser;
}

interface MeResponse {
  user: AuthUser;
  aal: 'aal1' | 'aal2';
  mfaRequired: boolean;
  sessionId: string | null;
  impersonatedBy: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  mfaPending: boolean;
  pendingEmail: string | null;
  impersonatedBy: string | null;
  login: (email: string, password: string) => Promise<{ mfaRequired: boolean; user: AuthUser }>;
  verify2fa: (code: string) => Promise<AuthUser>;
  cancel2fa: () => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  exitImpersonation: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [mfaPending, setMfaPending] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [impersonatedBy, setImpersonatedBy] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<MeResponse>('/auth/me', { skipAuthRedirect: true });
      setUser(res.user);
      setImpersonatedBy(res.impersonatedBy);
      if (res.mfaRequired && res.aal !== 'aal2') {
        setMfaPending(true);
        setPendingEmail(res.user.email);
      } else {
        setMfaPending(false);
      }
    } catch {
      setStoredAuth(null, null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuthRedirect: true,
    });
    setStoredAuth(res.accessToken, res.sessionId);
    setUser(res.user);
    if (res.mfaRequired) {
      setMfaPending(true);
      setPendingEmail(res.user.email);
    } else {
      setMfaPending(false);
      setPendingEmail(null);
    }
    return { mfaRequired: res.mfaRequired, user: res.user };
  }, []);

  const verify2fa = useCallback(
    async (code: string) => {
      const res = await apiRequest<{ accessToken: string }>('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
        skipAuthRedirect: true,
      });
      setStoredAuth(res.accessToken);
      setMfaPending(false);
      setPendingEmail(null);
      const me = await apiRequest<MeResponse>('/auth/me', { skipAuthRedirect: true });
      setUser(me.user);
      return me.user;
    },
    [],
  );

  const cancel2fa = useCallback(() => {
    setStoredAuth(null, null);
    setUser(null);
    setMfaPending(false);
    setPendingEmail(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await apiRequest('/auth/logout', { method: 'POST', skipAuthRedirect: true });
      }
    } finally {
      setStoredAuth(null, null);
      setUser(null);
      setMfaPending(false);
      setPendingEmail(null);
      setImpersonatedBy(null);
    }
  }, []);

  const exitImpersonation = useCallback(async () => {
    await logout();
  }, [logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user) && !mfaPending,
        mfaPending,
        pendingEmail,
        impersonatedBy,
        login,
        verify2fa,
        cancel2fa,
        refreshMe,
        logout,
        exitImpersonation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
