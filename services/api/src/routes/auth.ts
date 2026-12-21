import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { loadJose } from '../lib/jose.js';
import { z } from 'zod';
import { writeAuditLog, enqueueMailOutbox } from '../db/scoped.js';
import { env } from '../lib/env.js';
import { createSupabaseUserClient, supabaseAdmin } from '../lib/supabase.js';
import { resolveTenantFromRequest } from '../lib/tenantHost.js';
import { generateBackupCodes, hashCode, parseUserAgent } from '../lib/ua.js';
import { requireAuth, requireAuthAllowMfaPending } from '../middleware/auth.js';

const jwtSecretKey = new TextEncoder().encode(env.supabaseJwtSecret);

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const verify2faSchema = z.object({
  code: z.string().min(6).max(16),
  factorId: z.string().optional(),
});

const enable2faSchema = z.object({
  factorId: z.string().optional(),
  code: z.string().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetWithCodeSchema = z.object({
  email: z.string().email(),
  code: z.string().trim().min(6).max(12),
  newPassword: z.string().min(8).max(128),
});

const acceptInviteSchema = z.object({
  token: z.string().min(16),
  password: z.string().min(8).max(128),
});

export async function authRoutes(app: FastifyInstance) {
  const authRateLimit = {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  };

  app.post('/auth/login', authRateLimit, async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid email or password' },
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

    const email = parsed.data.email.trim().toLowerCase();
    const client = createSupabaseUserClient();
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password: parsed.data.password,
    });

    if (error || !data.user || !data.session) {
      return reply.code(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    const { data: userRow } = await supabaseAdmin
      .from('users')
      .select('id, account_id, email, name, role, status, publisher_id, totp_enabled')
      .eq('id', data.user.id)
      .maybeSingle();

    if (!userRow || userRow.status !== 'active') {
      return reply.code(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    if (
      tenantCtx.mode === 'tenant' &&
      tenantCtx.tenant &&
      (userRow.role === 'platform_owner' || userRow.account_id !== tenantCtx.tenant.id)
    ) {
      return reply.code(403).send({
        error: {
          code: 'WRONG_WORKSPACE',
          message: 'This account does not have access to this agency subdomain',
        },
      });
    }

    const isLocalTestHost =
      env.nodeEnv === 'test' ||
      !tenantCtx.host ||
      tenantCtx.host === 'localhost' ||
      tenantCtx.host === '127.0.0.1';

    if (tenantCtx.mode === 'main' && !isLocalTestHost && userRow.role !== 'platform_owner') {
      const { data: userAcct } = userRow.account_id
        ? await supabaseAdmin
            .from('accounts')
            .select('subdomain, subdomain_enabled')
            .eq('id', userRow.account_id)
            .maybeSingle()
        : { data: null };
      if (userAcct?.subdomain && userAcct.subdomain_enabled) {
        return reply.code(403).send({
          error: {
            code: 'WRONG_WORKSPACE',
            message: `Please sign in at your agency URL: https://${userAcct.subdomain}.${tenantCtx.rootDomain}/login`,
          },
        });
      }
      return reply.code(403).send({
        error: {
          code: 'WRONG_WORKSPACE',
          message: 'Main domain login is reserved for the Platform Owner',
        },
      });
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

    const ua = parseUserAgent(req.headers['user-agent']);
    const { data: sessionRow } = await supabaseAdmin
      .from('sessions')
      .insert({
        user_id: userRow.id,
        account_id: userRow.account_id,
        ip: req.ip,
        browser: ua.browser,
        device: ua.device,
        os: ua.os,
      })
      .select('id')
      .single();

    await supabaseAdmin
      .from('users')
      .update({ last_active_at: new Date().toISOString() })
      .eq('id', userRow.id);

    await writeAuditLog({
      accountId: userRow.account_id,
      actorId: userRow.id,
      actorRole: userRow.role,
      action: 'auth.login',
      entityType: 'session',
      entityId: sessionRow?.id ?? userRow.id,
      ip: req.ip,
    });

    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
      sessionId: sessionRow?.id ?? null,
      mfaRequired: roleRequiresMfa,
      user: {
        id: userRow.id,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role,
        accountId: userRow.account_id,
        publisherId: userRow.publisher_id,
        totpEnabled: Boolean(userRow.totp_enabled),
      },
    };
  });

  app.post(
    '/auth/2fa/verify',
    { ...authRateLimit, preHandler: [requireAuthAllowMfaPending] },
    async (req, reply) => {
      const parsed = verify2faSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid verification code' },
        });
      }

      const auth = req.auth!;
      const cleaned = parsed.data.code.replace(/\s+/g, '');

      // Check one-time backup code first if formatted with dash or 8+ hex chars
      if (cleaned.includes('-') || cleaned.length >= 8) {
        const hashed = hashCode(cleaned);
        const { data: backupRow } = await supabaseAdmin
          .from('user_backup_codes')
          .select('id')
          .eq('user_id', auth.userId)
          .eq('code_hash', hashed)
          .is('used_at', null)
          .maybeSingle();

        if (!backupRow) {
          return reply.code(401).send({
            error: { code: 'INVALID_2FA', message: 'Invalid verification code' },
          });
        }

        await supabaseAdmin
          .from('user_backup_codes')
          .update({ used_at: new Date().toISOString() })
          .eq('id', backupRow.id);

        const { SignJWT } = await loadJose();
        const aal2Token = await new SignJWT({
          sub: auth.userId,
          email: auth.email,
          role: 'authenticated',
          aal: 'aal2',
          account_id: auth.accountId,
          user_role: auth.role,
        })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuedAt()
          .setExpirationTime('1h')
          .sign(jwtSecretKey);

        return { accessToken: aal2Token, aal: 'aal2' };
      }

      const userClient = createSupabaseUserClient(auth.accessToken);
      const factorsRes = await userClient.auth.mfa.listFactors();
      const totpFactor =
        factorsRes.data?.totp.find((f) => f.id === parsed.data.factorId) ??
        factorsRes.data?.totp.find((f) => f.status === 'verified');

      if (!totpFactor) {
        return reply.code(400).send({
          error: { code: 'MFA_NOT_ENROLLED', message: 'No TOTP factor enrolled for this user' },
        });
      }

      const verifyRes = await userClient.auth.mfa.challengeAndVerify({
        factorId: totpFactor.id,
        code: cleaned,
      });

      if (verifyRes.error || !verifyRes.data) {
        return reply.code(401).send({
          error: { code: 'INVALID_2FA', message: 'Invalid authentication code' },
        });
      }

      return {
        accessToken: verifyRes.data.access_token,
        refreshToken: verifyRes.data.refresh_token,
        aal: 'aal2',
      };
    },
  );

  app.post(
    '/auth/logout',
    { preHandler: [requireAuthAllowMfaPending] },
    async (req) => {
      const auth = req.auth!;
      if (auth.sessionId) {
        await supabaseAdmin
          .from('sessions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('id', auth.sessionId)
          .eq('user_id', auth.userId);
      }
      return { ok: true };
    },
  );

  app.post('/auth/forgot', authRateLimit, async (req) => {
    const parsed = forgotSchema.safeParse(req.body);
    if (parsed.success) {
      const email = parsed.data.email.trim().toLowerCase();
      const { data: userRow } = await supabaseAdmin
        .from('users')
        .select('id, account_id, email')
        .eq('email', email)
        .maybeSingle();

      if (userRow) {
        const tenantCtx = await resolveTenantFromRequest(req);
        const originBase = tenantCtx.origin || env.corsOrigin;
        const userClient = createSupabaseUserClient();
        const { error: resetErr } = await userClient.auth.resetPasswordForEmail(email, {
          redirectTo: `${originBase}/forgot`,
        });
        if (resetErr) {
          req.log.warn({ err: resetErr.message, userId: userRow.id }, 'Supabase resetPasswordForEmail failed');
        }
        const resetToken = crypto.randomBytes(24).toString('hex');
        const link = `${originBase}/accept-invite?token=${resetToken}`;
        await enqueueMailOutbox({
          accountId: userRow.account_id,
          toEmail: userRow.email,
          subject: 'Reset your Brand Analytics password',
          body: `Reset link: ${link}`,
          meta: { type: 'password_reset', userId: userRow.id, inviteToken: resetToken, used: false },
        });
        req.log.info({ userId: userRow.id }, 'Password reset code/link requested');
      }
    }
    return { ok: true };
  });

  app.post('/auth/reset-with-code', authRateLimit, async (req, reply) => {
    const parsed = resetWithCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Valid email, 6-digit code, and 8+ char password required' },
      });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const { code, newPassword } = parsed.data;

    const userClient = createSupabaseUserClient();
    const { data, error } = await userClient.auth.verifyOtp({
      email,
      token: code,
      type: 'recovery',
    });

    if (error || !data.user) {
      return reply.code(400).send({
        error: { code: 'INVALID_CODE', message: 'Invalid or expired verification code' },
      });
    }

    const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(data.user.id, {
      password: newPassword,
    });
    if (updErr) {
      return reply.code(500).send({
        error: { code: 'RESET_FAILED', message: 'Could not update password' },
      });
    }

    const { data: userRow } = await supabaseAdmin
      .from('users')
      .select('id, account_id, role')
      .eq('id', data.user.id)
      .maybeSingle();

    await supabaseAdmin
      .from('sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', data.user.id)
      .is('revoked_at', null);

    if (userRow?.account_id) {
      await writeAuditLog({
        accountId: userRow.account_id,
        actorId: data.user.id,
        actorRole: userRow.role,
        action: 'auth.password_reset_otp',
        entityType: 'user',
        entityId: data.user.id,
        ip: req.ip,
      });
    }

    return { ok: true };
  });

  app.post('/auth/accept-invite', authRateLimit, async (req, reply) => {
    const parsed = acceptInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid invite token or password' },
      });
    }

    const { data: mailRows } = await supabaseAdmin
      .from('mail_outbox')
      .select('id, meta')
      .contains('meta', { inviteToken: parsed.data.token, used: false })
      .limit(1);

    const inviteRow = mailRows?.[0];
    const targetUserId = (inviteRow?.meta as Record<string, unknown> | undefined)?.userId;
    if (!inviteRow || typeof targetUserId !== 'string') {
      return reply.code(400).send({
        error: { code: 'INVALID_INVITE', message: 'Invite link is invalid or expired' },
      });
    }

    const { error: updateAuthErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
      password: parsed.data.password,
      email_confirm: true,
    });
    if (updateAuthErr) {
      return reply.code(500).send({
        error: { code: 'INVITE_FAILED', message: updateAuthErr.message },
      });
    }

    await supabaseAdmin.from('users').update({ status: 'active' }).eq('id', targetUserId);
    await supabaseAdmin.from('publishers').update({ status: 'active' }).eq('user_id', targetUserId);
    await supabaseAdmin
      .from('mail_outbox')
      .update({ meta: { ...(inviteRow.meta as Record<string, unknown>), used: true } })
      .eq('id', inviteRow.id);

    return { ok: true };
  });

  app.get('/auth/me', { preHandler: [requireAuthAllowMfaPending] }, async (req) => {
    const auth = req.auth!;
    let account: Record<string, unknown> | null = null;
    if (auth.accountId) {
      const { data } = await supabaseAdmin
        .from('accounts')
        .select('id, display_code, name, brand_name, currency, default_timezone, two_factor_required_roles')
        .eq('id', auth.accountId)
        .maybeSingle();
      account = data;
    }
    return {
      user: {
        id: auth.userId,
        email: auth.email,
        name: auth.name,
        role: auth.role,
        accountId: auth.accountId,
        publisherId: auth.publisherId,
        totpEnabled: auth.totpEnabled,
      },
      account,
      aal: auth.aal,
      mfaRequired: auth.mfaRequired,
      sessionId: auth.sessionId,
      impersonatedBy: auth.impersonatedBy,
    };
  });

  app.get('/auth/sessions', { preHandler: [requireAuth] }, async (req) => {
    const auth = req.auth!;
    const { data, error } = await supabaseAdmin
      .from('sessions')
      .select('id, ip, browser, device, os, last_activity_at, revoked_at, created_at')
      .eq('user_id', auth.userId)
      .is('revoked_at', null)
      .order('last_activity_at', { ascending: false });
    if (error) throw error;

    return {
      data: (data ?? []).map((row) => ({
        ...row,
        current: row.id === auth.sessionId,
      })),
    };
  });

  app.delete('/auth/sessions/:id', { preHandler: [requireAuth] }, async (req) => {
    const auth = req.auth!;
    const { id } = req.params as { id: string };
    await supabaseAdmin
      .from('sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', auth.userId);
    return { ok: true };
  });

  app.delete('/auth/sessions', { preHandler: [requireAuth] }, async (req) => {
    const auth = req.auth!;
    let query = supabaseAdmin
      .from('sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', auth.userId)
      .is('revoked_at', null);

    if (auth.sessionId) {
      query = query.neq('id', auth.sessionId);
    }
    await query;
    return { ok: true };
  });

  app.post('/auth/password', { preHandler: [requireAuth] }, async (req, reply) => {
    const parsed = passwordSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Password must be at least 8 characters' },
      });
    }
    const auth = req.auth!;
    const verifyClient = createSupabaseUserClient();
    const { error: signInErr } = await verifyClient.auth.signInWithPassword({
      email: auth.email,
      password: parsed.data.currentPassword,
    });
    if (signInErr) {
      return reply.code(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' },
      });
    }

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(auth.userId, {
      password: parsed.data.newPassword,
    });
    if (updateErr) {
      return reply.code(500).send({
        error: { code: 'PASSWORD_UPDATE_FAILED', message: updateErr.message },
      });
    }

    await writeAuditLog({
      accountId: auth.accountId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: auth.userId,
      ip: req.ip,
    });
    return { ok: true };
  });

  app.post(
    '/auth/2fa/enable',
    { preHandler: [requireAuthAllowMfaPending] },
    async (req, reply) => {
      const parsed = enable2faSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid request' },
        });
      }

      const auth = req.auth!;
      const userClient = createSupabaseUserClient(auth.accessToken);

      if (!parsed.data.factorId || !parsed.data.code) {
        const enrollRes = await userClient.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: `Authenticator-${Date.now()}`,
        });
        if (enrollRes.error || !enrollRes.data) {
          return reply.code(400).send({
            error: {
              code: 'MFA_ENROLL_FAILED',
              message: enrollRes.error?.message ?? 'Unable to enroll TOTP',
            },
          });
        }
        return {
          factorId: enrollRes.data.id,
          qrCode: enrollRes.data.totp.qr_code,
          secret: enrollRes.data.totp.secret,
          uri: enrollRes.data.totp.uri,
        };
      }

      const verifyRes = await userClient.auth.mfa.challengeAndVerify({
        factorId: parsed.data.factorId,
        code: parsed.data.code.replace(/\s+/g, ''),
      });
      if (verifyRes.error || !verifyRes.data) {
        return reply.code(401).send({
          error: { code: 'INVALID_2FA', message: 'Invalid verification code' },
        });
      }

      const backupCodes = generateBackupCodes(8);
      await supabaseAdmin.from('user_backup_codes').delete().eq('user_id', auth.userId);
      await supabaseAdmin.from('user_backup_codes').insert(
        backupCodes.map((c) => ({
          user_id: auth.userId,
          account_id: auth.accountId,
          code_hash: hashCode(c),
        })),
      );
      await supabaseAdmin.from('users').update({ totp_enabled: true }).eq('id', auth.userId);

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'auth.2fa_enabled',
        entityType: 'user',
        entityId: auth.userId,
        ip: req.ip,
      });

      return {
        ok: true,
        backupCodes,
        accessToken: verifyRes.data.access_token,
        refreshToken: verifyRes.data.refresh_token,
      };
    },
  );

  app.post('/auth/2fa/disable', { preHandler: [requireAuth] }, async (req) => {
    const auth = req.auth!;
    const userClient = createSupabaseUserClient(auth.accessToken);
    const factorsRes = await userClient.auth.mfa.listFactors();
    for (const f of factorsRes.data?.totp ?? []) {
      await userClient.auth.mfa.unenroll({ factorId: f.id });
    }
    await supabaseAdmin.from('user_backup_codes').delete().eq('user_id', auth.userId);
    await supabaseAdmin.from('users').update({ totp_enabled: false }).eq('id', auth.userId);

    await writeAuditLog({
      accountId: auth.accountId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'auth.2fa_disabled',
      entityType: 'user',
      entityId: auth.userId,
      ip: req.ip,
    });

    return { ok: true };
  });
}
