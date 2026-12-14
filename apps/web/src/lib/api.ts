const API_BASE = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:4000/api/v1';

export const TOKEN_KEY = 'ba_access_token';
export const SESSION_ID_KEY = 'ba_session_id';

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string[]>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function getStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredSessionId(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_ID_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string | null, sessionId?: string | null) {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
    else window.sessionStorage.removeItem(TOKEN_KEY);

    if (sessionId !== undefined) {
      if (sessionId) window.sessionStorage.setItem(SESSION_ID_KEY, sessionId);
      else window.sessionStorage.removeItem(SESSION_ID_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRedirect?: boolean } = {},
): Promise<T> {
  const token = getStoredToken();
  const sessionId = getStoredSessionId();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (sessionId) {
    headers.set('x-session-id', sessionId);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errObj = payload?.error ?? {};
    if (
      res.status === 401 &&
      !options.skipAuthRedirect &&
      typeof window !== 'undefined' &&
      !window.location.pathname.startsWith('/login')
    ) {
      setStoredAuth(null, null);
      const returnUrl = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.assign(`/login?returnUrl=${returnUrl}`);
    }
    throw new ApiError(
      res.status,
      errObj.code ?? 'REQUEST_FAILED',
      errObj.message ?? `Request failed (${res.status})`,
      errObj.fields,
    );
  }

  return payload as T;
}
