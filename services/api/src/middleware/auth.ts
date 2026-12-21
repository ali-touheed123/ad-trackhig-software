import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { hasPermission, type Permission, type Role } from '@brand-analytics/shared';
import { pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { ipMatchesCidr, sha256Hex } from '../lib/security.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { resolveTenantFromRequest } from '../lib/tenantHost.js';

type JWTPayload = Record<string, unknown> & { sub?: string; exp?: number; email?: string; role?: string; aal?: string; account_id?: string; user_role?: string; impersonated_by?: string };

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  accountId: string | null;
  role: Role;
  status: string;
  publisherId: string | null;
  totpEnabled: boolean;
  aal: 'aal1' | 'aal2';
  mfaRequired: boolean;
  sessionId: string | null;
  impersonatedBy: string | null;
  accessToken: string;
  apiKeyScopes?: string[];
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

type JwkKey = crypto.webcrypto.JsonWebKey & { kid?: string; alg?: string };
const jwtSecretKey = env.supabaseJwtSecret;
let jwksCache: { fetchedAt: number; keys: JwkKey[] } | null = null;

function base64UrlDecode(str: string): Buffer {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

async function getJwksKeys(): Promise<JwkKey[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < 300_000) {
    return jwksCache.keys;
  }
  const res = await fetch(`${env.supabaseUrl}/auth/v1/.well-known/jwks.json`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = { fetchedAt: Date.now(), keys };
  return keys;
}

async function verifySupabaseJwt(token: string): Promise<JWTPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as { alg?: string; kid?: string };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as JWTPayload;
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = base64UrlDecode(sigB64);

  if (header.alg === 'HS256') {
    const expected = crypto.createHmac('sha256', jwtSecretKey).update(signingInput).digest();
    if (expected.length !== signature.length || !crypto.timingSafeEqual(expected, signature)) {
      throw new Error('Invalid HS256 signature');
    }
  } else if (header.alg === 'ES256') {
    const keys = await getJwksKeys();
    const jwk = keys.find((k) => !header.kid || k.kid === header.kid);
    if (!jwk) throw new Error('Matching JWK not found');
    const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify('sha256', signingInput, { key: pubKey, dsaEncoding: 'ieee-p1363' }, signature);
    if (!ok) throw new Error('Invalid ES256 signature');
  } else {
    // Fallback to Supabase Auth verification for any other algorithm (e.g. RS256)
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) throw new Error(error?.message ?? 'Invalid token');
    return {
      ...payload,
      sub: data.user.id,
      email: data.user.email,
    };
  }

  if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
    throw new Error('JWT expired');
  }
  return payload;
}

function extractToken(req: FastifyRequest): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.ba_access_token;
  return cookieToken || null;
}

function extractSessionId(req: FastifyRequest): string | null {
  const headerVal = req.headers['x-session-id'];
  if (typeof headerVal === 'string' && headerVal.trim()) return headerVal.trim();
  const cookieVal = req.cookies?.ba_session_id;
  return cookieVal || null;
}

async function checkOperatorIpAllowlist(accountId: string, role: Role, ip: string): Promise<boolean> {
  if (!['owner', 'manager', 'finance'].includes(role)) return true;
  const res = await pgPool.query(`select cidr from public.ip_allowlist where account_id = $1`, [accountId]);
  if (res.rows.length === 0) return true;
  return res.rows.some((r) => ipMatchesCidr(ip, r.cidr as string));
}

async function authenticateRequest(
  req: FastifyRequest,
  reply: FastifyReply,
  allowMfaPending: boolean,
): Promise<void> {
  const token = extractToken(req);
  if (!token) {
    return reply.code(401).send({
      error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
    });
  }

  const tenantCtx = await resolveTenantFromRequest(req);
  if (tenantCtx.mode === 'tenant') {
    if (!tenantCtx.tenant || tenantCtx.tenant.deletedAt || !tenantCtx.tenant.subdomainEnabled) {
      return reply.code(404).send({
        error: { code: 'WORKSPACE_NOT_FOUND', message: 'Workspace not found or subdomain disabled' },
      });
    }
    if (tenantCtx.tenant.status === 'suspended') {
      return reply.code(403).send({
        error: { code: 'ACCOUNT_SUSPENDED', message: 'Workspace is suspended' },
      });
    }
  }

  // API key Bearer authentication (hashed SHA-256 + per-key Redis rate limit)
  if (token.startsWith('ba_live_')) {
    const keyHash = sha256Hex(token);
    const keyRes = await pgPool.query(
      `select id, account_id, created_by, name, scopes, rate_limit_per_min, revoked_at
       from public.api_keys
       where key_hash = $1
       limit 1`,
      [keyHash],
    );
    if (keyRes.rows.length === 0 || keyRes.rows[0].revoked_at !== null) {
      return reply.code(401).send({
        error: { code: 'INVALID_API_KEY', message: 'Invalid or revoked API key' },
      });
    }
    const apiKey = keyRes.rows[0];
    if (tenantCtx.mode === 'tenant' && tenantCtx.tenant && apiKey.account_id !== tenantCtx.tenant.id) {
      return reply.code(403).send({
        error: { code: 'WRONG_WORKSPACE', message: 'API key does not belong to this workspace' },
      });
    }
    const minuteBucket = Math.floor(Date.now() / 60_000);
    const rlKey = `rate:apikey:${apiKey.id}:${minuteBucket}`;
    const currentCount = await redis.incr(rlKey);
    if (currentCount === 1) {
      await redis.expire(rlKey, 65);
    }
    if (currentCount > Number(apiKey.rate_limit_per_min ?? 60)) {
      return reply.code(429).send({
        error: { code: 'RATE_LIMITED', message: 'API key rate limit exceeded' },
      });
    }

    const allowedIp = await checkOperatorIpAllowlist(apiKey.account_id, 'owner', req.ip);
    if (!allowedIp) {
      return reply.code(403).send({
        error: { code: 'IP_NOT_ALLOWED', message: 'Request IP is not in the account IP allowlist' },
      });
    }

    await pgPool.query(`update public.api_keys set last_used_at = now() where id = $1`, [apiKey.id]);

    req.auth = {
      userId: apiKey.created_by ?? apiKey.id,
      email: `apikey+${apiKey.id}@internal`,
      name: apiKey.name,
      accountId: apiKey.account_id,
      role: 'owner',
      status: 'active',
      publisherId: null,
      totpEnabled: true,
      aal: 'aal2',
      mfaRequired: false,
      sessionId: null,
      impersonatedBy: null,
      accessToken: token,
      apiKeyScopes: Array.isArray(apiKey.scopes) ? apiKey.scopes : [],
    };
    return;
  }

  let payload: JWTPayload;
  try {
    payload = await verifySupabaseJwt(token);
  } catch (err) {
    req.log.warn({ err: err instanceof Error ? err.message : String(err) }, 'jwt verification failed');
    return reply.code(401).send({
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired session' },
    });
  }

  const userId = payload.sub;
  if (!userId) {
    return reply.code(401).send({
      error: { code: 'INVALID_TOKEN', message: 'Invalid session subject' },
    });
  }

  const { data: userRow, error: userErr } = await supabaseAdmin
    .from('users')
    .select('id, account_id, email, name, role, status, publisher_id, totp_enabled')
    .eq('id', userId)
    .maybeSingle();

  if (userErr || !userRow) {
    return reply.code(401).send({
      error: { code: 'UNAUTHORIZED', message: 'User record not found' },
    });
  }

  if (userRow.status !== 'active') {
    return reply.code(403).send({
      error: { code: 'ACCOUNT_INACTIVE', message: 'Account is not active' },
    });
  }

  if (
    tenantCtx.mode === 'tenant' &&
    tenantCtx.tenant &&
    (userRow.role === 'platform_owner' || userRow.account_id !== tenantCtx.tenant.id)
  ) {
    return reply.code(403).send({
      error: { code: 'WRONG_WORKSPACE', message: 'User does not belong to this workspace subdomain' },
    });
  }

  const isLocalTestHost =
    env.nodeEnv === 'test' ||
    !tenantCtx.host ||
    tenantCtx.host === 'localhost' ||
    tenantCtx.host === '127.0.0.1';

  if (
    tenantCtx.mode === 'main' &&
    !isLocalTestHost &&
    userRow.role !== 'platform_owner' &&
    !payload.impersonated_by
  ) {
    return reply.code(403).send({
      error: {
        code: 'WRONG_WORKSPACE',
        message: 'Please access your workspace via your agency subdomain',
      },
    });
  }

  const sessionId = extractSessionId(req);
  if (sessionId) {
    const { data: sess } = await supabaseAdmin
      .from('sessions')
      .select('id, revoked_at')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!sess || sess.revoked_at !== null) {
      return reply.code(401).send({
        error: { code: 'SESSION_REVOKED', message: 'Session has been revoked' },
      });
    }

    await supabaseAdmin
      .from('sessions')
      .update({ last_activity_at: new Date().toISOString() })
      .eq('id', sessionId);
  }

  let roleRequiresMfa = Boolean(userRow.totp_enabled);
  if (userRow.account_id) {
    const { data: acct } = await supabaseAdmin
      .from('accounts')
      .select('status, deleted_at, two_factor_required_roles')
      .eq('id', userRow.account_id)
      .maybeSingle();

    if (acct?.status === 'suspended' || acct?.deleted_at) {
      return reply.code(403).send({
        error: { code: 'ACCOUNT_SUSPENDED', message: 'Workspace is suspended' },
      });
    }
    if (Array.isArray(acct?.two_factor_required_roles)) {
      if (acct.two_factor_required_roles.includes(userRow.role)) {
        roleRequiresMfa = true;
      }
    }
  }

  const rawAal = typeof payload.aal === 'string' ? payload.aal : 'aal1';
  const aal: 'aal1' | 'aal2' = rawAal === 'aal2' ? 'aal2' : 'aal1';

  if (!allowMfaPending && roleRequiresMfa && aal !== 'aal2') {
    return reply.code(403).send({
      error: { code: 'MFA_REQUIRED', message: 'Two-factor verification required' },
    });
  }

  if (userRow.account_id) {
    const allowedIp = await checkOperatorIpAllowlist(userRow.account_id, userRow.role as Role, req.ip);
    if (!allowedIp) {
      return reply.code(403).send({
        error: { code: 'IP_NOT_ALLOWED', message: 'Your IP address is not in the operator panel allowlist' },
      });
    }
  }

  req.auth = {
    userId: userRow.id,
    email: userRow.email,
    name: userRow.name,
    accountId: userRow.account_id,
    role: userRow.role as Role,
    status: userRow.status,
    publisherId: userRow.publisher_id,
    totpEnabled: Boolean(userRow.totp_enabled),
    aal,
    mfaRequired: roleRequiresMfa,
    sessionId,
    impersonatedBy: typeof payload.impersonated_by === 'string' ? payload.impersonated_by : null,
    accessToken: token,
  };
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  return authenticateRequest(req, reply, false);
}

export async function requireAuthAllowMfaPending(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  return authenticateRequest(req, reply, true);
}

export function requireRole(allowedRoles: readonly Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!req.auth) {
      return reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }
    if (req.auth.apiKeyScopes) {
      return reply.code(403).send({
        error: { code: 'FORBIDDEN', message: 'API keys cannot access role-restricted endpoints' },
      });
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return reply.code(403).send({
        error: { code: 'FORBIDDEN', message: 'Insufficient role permissions' },
      });
    }
  };
}

export function requirePermission(permission: Permission) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!req.auth) {
      return reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }
    if (req.auth.apiKeyScopes) {
      if (
        permission === 'platform:manage' ||
        (!req.auth.apiKeyScopes.includes(permission) && !req.auth.apiKeyScopes.includes('*'))
      ) {
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: `API key missing scope: ${permission}` },
        });
      }
      return;
    }
    if (!hasPermission(req.auth.role, permission)) {
      return reply.code(403).send({
        error: { code: 'FORBIDDEN', message: `Missing permission: ${permission}` },
      });
    }
  };
}
