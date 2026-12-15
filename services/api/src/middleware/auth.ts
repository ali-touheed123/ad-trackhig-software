import type { FastifyReply, FastifyRequest } from 'fastify';
import type { JWTPayload } from 'jose';
import { loadJose } from '../lib/jose.js';
import { hasPermission, type Permission, type Role } from '@brand-analytics/shared';
import { pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { ipMatchesCidr, sha256Hex } from '../lib/security.js';
import { supabaseAdmin } from '../lib/supabase.js';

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

const jwtSecretKey = new TextEncoder().encode(env.supabaseJwtSecret);
let jwksCache: ReturnType<typeof import('jose')['createRemoteJWKSet']> | null = null;

async function verifySupabaseJwt(token: string): Promise<JWTPayload> {
  const { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } = await loadJose();
  if (!jwksCache) {
    jwksCache = createRemoteJWKSet(new URL(`${env.supabaseUrl}/auth/v1/.well-known/jwks.json`));
  }
  const header = decodeProtectedHeader(token);
  if (header.alg === 'HS256') {
    const { payload } = await jwtVerify(token, jwtSecretKey);
    return payload;
  }
  const { payload } = await jwtVerify(token, jwksCache);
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
  } catch {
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
      .select('status, two_factor_required_roles')
      .eq('id', userRow.account_id)
      .maybeSingle();

    if (acct?.status === 'suspended') {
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
