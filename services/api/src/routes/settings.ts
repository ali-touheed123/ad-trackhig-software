import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pgPool } from '../lib/clients.js';
import {
  checkHexContrastAgainstWhite,
  ipMatchesCidr,
  normalizeIp,
  validateLogoFile,
} from '../lib/security.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const brandPatchSchema = z.object({
  brandName: z.string().min(1).max(80).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  customLoginDomain: z.string().max(160).nullable().optional(),
});

const logoUploadSchema = z.object({
  filename: z.string().min(1).max(120),
  mimeType: z.enum(['image/png', 'image/svg+xml']),
  dataBase64: z.string().min(10).max(4_000_000),
});

const inviteTeamSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  role: z.enum(['owner', 'manager', 'finance']),
});

const updateTeamSchema = z.object({
  role: z.enum(['owner', 'manager', 'finance']).optional(),
  status: z.enum(['active', 'paused']).optional(),
  name: z.string().min(2).max(80).optional(),
});

const securityPatchSchema = z.object({
  twoFactorRequiredRoles: z.array(z.enum(['owner', 'manager', 'finance', 'publisher', 'sub_publisher'])).optional(),
  loginAlertsEnabled: z.boolean().optional(),
  sessionTimeoutMinutes: z.number().int().min(15).max(43200).optional(),
});

const preferencesPatchSchema = z.object({
  defaultTimezone: z.string().min(2).max(80).optional(),
  currency: z.string().length(3).optional(),
  defaultLanguage: z.enum(['en', 'ur']).optional(),
});

const ipAllowlistAddSchema = z.object({
  cidr: z.string().min(3).max(64),
  label: z.string().max(100).optional(),
  confirmLockout: z.boolean().optional(),
});

const fraudRulePatchSchema = z.object({
  enabled: z.boolean().optional(),
  weight: z.number().min(0).max(1).optional(),
  action: z.enum(['flag', 'hold', 'block']).optional(),
  config: z.record(z.unknown()).optional(),
});

async function writeSettingsAudit(
  accountId: string,
  actorId: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string,
  before: unknown,
  after: unknown,
  ip: string,
) {
  await pgPool.query(
    `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, before, after, ip)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [
      accountId,
      actorId,
      actorRole,
      action,
      entityType,
      entityId,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      ip,
    ],
  );
}

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  // 1. BRAND
  app.get(
    '/settings/brand',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req, reply) => {
      const accountId = req.auth!.accountId;
      if (!accountId) return reply.code(400).send({ error: { code: 'NO_ACCOUNT', message: 'No account context' } });

      const res = await pgPool.query(
        `select id, brand_name, logo_url, accent_color, custom_login_domain, currency, default_timezone, default_language
         from public.accounts where id = $1`,
        [accountId],
      );
      const row = res.rows[0];
      return {
        brand: {
          brandName: row.brand_name,
          logoUrl: row.logo_url,
          accentColor: row.accent_color,
          customLoginDomain: row.custom_login_domain,
          currency: row.currency,
          defaultTimezone: row.default_timezone,
          defaultLanguage: row.default_language,
        },
      };
    },
  );

  app.patch(
    '/settings/brand',
    { preHandler: [requireAuth, requirePermission('settings:brand_write')] },
    async (req, reply) => {
      const parsed = brandPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid brand settings', details: parsed.error.flatten() } });
      }
      const accountId = req.auth!.accountId!;
      const body = parsed.data;

      if (body.accentColor) {
        const contrast = checkHexContrastAgainstWhite(body.accentColor);
        if (!contrast.valid) {
          return reply.code(400).send({
            error: {
              code: 'LOW_CONTRAST',
              message: `Accent colour contrast ratio against white is ${contrast.ratio}:1 (minimum 3.0:1 required)`,
            },
          });
        }
      }

      const beforeRes = await pgPool.query(
        `select brand_name, accent_color, custom_login_domain from public.accounts where id = $1`,
        [accountId],
      );
      const before = beforeRes.rows[0];

      const updated = await pgPool.query(
        `update public.accounts
         set brand_name = coalesce($2, brand_name),
             accent_color = coalesce($3, accent_color),
             custom_login_domain = case when $4::boolean then $5 else custom_login_domain end
         where id = $1
         returning brand_name, logo_url, accent_color, custom_login_domain`,
        [
          accountId,
          body.brandName ?? null,
          body.accentColor ?? null,
          body.customLoginDomain !== undefined,
          body.customLoginDomain ? body.customLoginDomain.trim().toLowerCase() : null,
        ],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.brand.updated',
        'account',
        accountId,
        before,
        updated.rows[0],
        req.ip,
      );

      return {
        brand: {
          brandName: updated.rows[0].brand_name,
          logoUrl: updated.rows[0].logo_url,
          accentColor: updated.rows[0].accent_color,
          customLoginDomain: updated.rows[0].custom_login_domain,
        },
      };
    },
  );

  app.post(
    '/settings/brand/logo',
    { preHandler: [requireAuth, requirePermission('settings:brand_write')] },
    async (req, reply) => {
      const parsed = logoUploadSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid logo payload' } });
      }
      const accountId = req.auth!.accountId!;
      const raw = parsed.data.dataBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(raw, 'base64');
      const check = validateLogoFile(parsed.data.mimeType, buf);
      if (!check.valid) {
        return reply.code(400).send({ error: { code: 'INVALID_LOGO', message: check.reason } });
      }

      const ext = parsed.data.mimeType === 'image/png' ? 'png' : 'svg';
      const storagePath = `${accountId}/logo-${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabaseAdmin.storage
        .from('brand-logos')
        .upload(storagePath, buf, { contentType: parsed.data.mimeType, upsert: true });

      if (uploadErr) {
        return reply.code(500).send({ error: { code: 'STORAGE_ERROR', message: uploadErr.message } });
      }

      const { data: pubData } = supabaseAdmin.storage.from('brand-logos').getPublicUrl(storagePath);
      const logoUrl = pubData.publicUrl;

      await pgPool.query(`update public.accounts set logo_url = $2 where id = $1`, [accountId, logoUrl]);

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.brand.logo_uploaded',
        'account',
        accountId,
        null,
        { logoUrl, width: check.width, height: check.height },
        req.ip,
      );

      return { logoUrl, width: check.width, height: check.height };
    },
  );

  // 2. TEAM
  app.get(
    '/settings/team',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `select id, email, name, role, status, totp_enabled, last_active_at, created_at
         from public.users
         where account_id = $1 and role in ('owner', 'manager', 'finance')
         order by created_at asc`,
        [accountId],
      );
      return { data: res.rows };
    },
  );

  app.post(
    '/settings/team/invite',
    { preHandler: [requireAuth, requirePermission('settings:team_write')] },
    async (req, reply) => {
      const parsed = inviteTeamSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid invite payload', details: parsed.error.flatten() } });
      }
      const accountId = req.auth!.accountId!;
      const email = parsed.data.email.trim().toLowerCase();

      const existing = await pgPool.query(`select id from public.users where email = $1`, [email]);
      if (existing.rows.length > 0) {
        return reply.code(409).send({ error: { code: 'EMAIL_EXISTS', message: 'A user with this email already exists' } });
      }

      const tempPassword = crypto.randomBytes(16).toString('hex');
      const { data: authUser, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        app_metadata: { account_id: accountId, user_role: parsed.data.role },
      });

      if (authErr || !authUser.user) {
        return reply.code(400).send({ error: { code: 'AUTH_CREATE_FAILED', message: authErr?.message ?? 'Failed to create user' } });
      }

      const inserted = await pgPool.query(
        `insert into public.users (id, account_id, email, name, role, status)
         values ($1, $2, $3, $4, $5, 'active')
         returning id, email, name, role, status, totp_enabled, created_at`,
        [authUser.user.id, accountId, email, parsed.data.name.trim(), parsed.data.role],
      );

      await pgPool.query(
        `insert into public.mail_outbox (account_id, to_email, subject, body, meta)
         values ($1, $2, $3, $4, '{"template":"team_invite"}'::jsonb)`,
        [
          accountId,
          email,
          `You're invited to Brand Analytics (${parsed.data.role})`,
          `Hello ${parsed.data.name}, you have been invited as ${parsed.data.role}. Please sign in and set your password.`,
        ],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.team.invited',
        'user',
        authUser.user.id,
        null,
        { email, role: parsed.data.role },
        req.ip,
      );

      return reply.code(201).send({ member: inserted.rows[0] });
    },
  );

  app.patch(
    '/settings/team/:id',
    { preHandler: [requireAuth, requirePermission('settings:team_write')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = updateTeamSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid team update' } });
      }
      const accountId = req.auth!.accountId!;

      const targetRes = await pgPool.query(
        `select id, role, status, name from public.users where id = $1 and account_id = $2 and role in ('owner', 'manager', 'finance')`,
        [id, accountId],
      );
      if (targetRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Team member not found' } });
      }
      const target = targetRes.rows[0];

      const nextRole = parsed.data.role ?? target.role;
      const nextStatus = parsed.data.status ?? target.status;

      if (target.role === 'owner' && target.status === 'active' && (nextRole !== 'owner' || nextStatus !== 'active')) {
        const ownersCount = await pgPool.query(
          `select count(*)::int as cnt from public.users where account_id = $1 and role = 'owner' and status = 'active'`,
          [accountId],
        );
        if (ownersCount.rows[0].cnt <= 1) {
          return reply.code(400).send({
            error: { code: 'LAST_OWNER', message: 'Cannot demote or deactivate the last active owner' },
          });
        }
      }

      const updated = await pgPool.query(
        `update public.users
         set role = coalesce($3, role),
             status = coalesce($4, status),
             name = coalesce($5, name)
         where id = $1 and account_id = $2
         returning id, email, name, role, status, totp_enabled, last_active_at`,
        [id, accountId, parsed.data.role ?? null, parsed.data.status ?? null, parsed.data.name ?? null],
      );

      if (parsed.data.role) {
        await supabaseAdmin.auth.admin.updateUserById(id, {
          app_metadata: { account_id: accountId, user_role: parsed.data.role },
        });
      }

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.team.updated',
        'user',
        id,
        target,
        updated.rows[0],
        req.ip,
      );

      return { member: updated.rows[0] };
    },
  );

  app.delete(
    '/settings/team/:id',
    { preHandler: [requireAuth, requirePermission('settings:team_write')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const accountId = req.auth!.accountId!;

      const targetRes = await pgPool.query(
        `select id, role, status from public.users where id = $1 and account_id = $2 and role in ('owner', 'manager', 'finance')`,
        [id, accountId],
      );
      if (targetRes.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Team member not found' } });
      }
      const target = targetRes.rows[0];

      if (target.role === 'owner' && target.status === 'active') {
        const ownersCount = await pgPool.query(
          `select count(*)::int as cnt from public.users where account_id = $1 and role = 'owner' and status = 'active'`,
          [accountId],
        );
        if (ownersCount.rows[0].cnt <= 1) {
          return reply.code(400).send({
            error: { code: 'LAST_OWNER', message: 'Cannot remove the last active owner' },
          });
        }
      }

      await pgPool.query(
        `update public.users set status = 'paused' where id = $1 and account_id = $2`,
        [id, accountId],
      );
      await pgPool.query(
        `update public.sessions set revoked_at = now() where user_id = $1 and revoked_at is null`,
        [id],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.team.deactivated',
        'user',
        id,
        target,
        { status: 'paused' },
        req.ip,
      );

      return { ok: true };
    },
  );

  // 3. SECURITY SETTINGS & AUDIT LOG
  app.get(
    '/settings/security',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `select two_factor_required_roles, login_alerts_enabled, session_timeout_minutes
         from public.accounts where id = $1`,
        [accountId],
      );
      const row = res.rows[0];
      return {
        security: {
          twoFactorRequiredRoles: row.two_factor_required_roles ?? [],
          loginAlertsEnabled: row.login_alerts_enabled,
          sessionTimeoutMinutes: row.session_timeout_minutes,
        },
      };
    },
  );

  app.patch(
    '/settings/security',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const parsed = securityPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid security settings' } });
      }
      const accountId = req.auth!.accountId!;
      const beforeRes = await pgPool.query(
        `select two_factor_required_roles, login_alerts_enabled, session_timeout_minutes from public.accounts where id = $1`,
        [accountId],
      );

      const updated = await pgPool.query(
        `update public.accounts
         set two_factor_required_roles = coalesce($2, two_factor_required_roles),
             login_alerts_enabled = coalesce($3, login_alerts_enabled),
             session_timeout_minutes = coalesce($4, session_timeout_minutes)
         where id = $1
         returning two_factor_required_roles, login_alerts_enabled, session_timeout_minutes`,
        [
          accountId,
          parsed.data.twoFactorRequiredRoles ?? null,
          parsed.data.loginAlertsEnabled ?? null,
          parsed.data.sessionTimeoutMinutes ?? null,
        ],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.security.updated',
        'account',
        accountId,
        beforeRes.rows[0],
        updated.rows[0],
        req.ip,
      );

      return {
        security: {
          twoFactorRequiredRoles: updated.rows[0].two_factor_required_roles,
          loginAlertsEnabled: updated.rows[0].login_alerts_enabled,
          sessionTimeoutMinutes: updated.rows[0].session_timeout_minutes,
        },
      };
    },
  );

  app.get(
    '/audit-log',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const q = req.query as {
        actorId?: string;
        entityType?: string;
        action?: string;
        from?: string;
        to?: string;
        page?: string;
        limit?: string;
      };
      const page = Math.max(1, Number(q.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(q.limit ?? 25)));
      const offset = (page - 1) * limit;

      const conditions: string[] = ['a.account_id = $1'];
      const params: unknown[] = [accountId];
      let idx = 2;

      if (q.actorId) {
        conditions.push(`a.actor_id = $${idx++}`);
        params.push(q.actorId);
      }
      if (q.entityType) {
        conditions.push(`a.entity_type = $${idx++}`);
        params.push(q.entityType);
      }
      if (q.action) {
        conditions.push(`a.action ilike $${idx++}`);
        params.push(`%${q.action}%`);
      }
      if (q.from) {
        conditions.push(`a.at >= $${idx++}::timestamptz`);
        params.push(q.from);
      }
      if (q.to) {
        conditions.push(`a.at <= $${idx++}::timestamptz`);
        params.push(q.to);
      }

      const where = conditions.join(' and ');
      const countRes = await pgPool.query(
        `select count(*)::int as total from public.audit_logs a where ${where}`,
        params,
      );
      const rowsRes = await pgPool.query(
        `select a.id, a.actor_id, u.email as actor_email, u.name as actor_name, a.actor_role,
                a.action, a.entity_type, a.entity_id, a.before, a.after, a.ip, a.at
         from public.audit_logs a
         left join public.users u on u.id = a.actor_id
         where ${where}
         order by a.at desc
         limit $${idx++} offset $${idx++}`,
        [...params, limit, offset],
      );

      return {
        data: rowsRes.rows,
        pagination: { page, limit, total: countRes.rows[0].total },
      };
    },
  );

  // 4. REFERRER EXCLUSIONS
  app.get(
    '/settings/referrer-exclusions',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `select re.id, re.publisher_id, re.created_at, p.display_code, p.name as publisher_name
         from public.referrer_exclusions re
         join public.publishers p on p.id = re.publisher_id
         where re.account_id = $1
         order by re.created_at desc`,
        [accountId],
      );
      return { data: res.rows };
    },
  );

  app.post(
    '/settings/referrer-exclusions',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const parsed = z.object({ publisherId: z.string().uuid() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Valid publisherId required' } });
      }
      const accountId = req.auth!.accountId!;
      const pubCheck = await pgPool.query(
        `select id from public.publishers where id = $1 and account_id = $2`,
        [parsed.data.publisherId, accountId],
      );
      if (pubCheck.rows.length === 0) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });
      }

      const inserted = await pgPool.query(
        `insert into public.referrer_exclusions (account_id, publisher_id)
         values ($1, $2)
         on conflict (account_id, publisher_id) do update set publisher_id = excluded.publisher_id
         returning id, publisher_id, created_at`,
        [accountId, parsed.data.publisherId],
      );

      return reply.code(201).send({ exclusion: inserted.rows[0] });
    },
  );

  app.delete(
    '/settings/referrer-exclusions/:publisherId',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req) => {
      const { publisherId } = req.params as { publisherId: string };
      await pgPool.query(
        `delete from public.referrer_exclusions where account_id = $1 and publisher_id = $2`,
        [req.auth!.accountId!, publisherId],
      );
      return { ok: true };
    },
  );

  // 5. IP ALLOWLIST (OPERATOR PANEL ONLY)
  app.get(
    '/settings/ip-allowlist',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const res = await pgPool.query(
        `select id, cidr, label, created_at from public.ip_allowlist where account_id = $1 order by created_at desc`,
        [accountId],
      );
      return {
        data: res.rows,
        currentIp: normalizeIp(req.ip),
      };
    },
  );

  app.post(
    '/settings/ip-allowlist',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req, reply) => {
      const parsed = ipAllowlistAddSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid CIDR' } });
      }
      const accountId = req.auth!.accountId!;
      const currentIp = normalizeIp(req.ip);
      const existing = await pgPool.query(
        `select cidr from public.ip_allowlist where account_id = $1`,
        [accountId],
      );
      const resultingCidrs = [...existing.rows.map((r: { cidr: string }) => r.cidr), parsed.data.cidr.trim()];
      const currentMatches = resultingCidrs.some((c) => ipMatchesCidr(currentIp, c));

      if (!currentMatches && !parsed.data.confirmLockout) {
        return reply.code(409).send({
          error: {
            code: 'LOCKOUT_RISK',
            message: `Your current IP (${currentIp}) is not covered by the allowlist. Pass confirmLockout: true to proceed anyway.`,
          },
        });
      }

      const inserted = await pgPool.query(
        `insert into public.ip_allowlist (account_id, cidr, label, created_by)
         values ($1, $2, $3, $4)
         on conflict (account_id, cidr) do update set label = excluded.label
         returning id, cidr, label, created_at`,
        [accountId, parsed.data.cidr.trim(), parsed.data.label ?? null, req.auth!.userId],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.ip_allowlist.added',
        'ip_allowlist',
        inserted.rows[0].id,
        null,
        inserted.rows[0],
        currentIp,
      );

      return reply.code(201).send({ entry: inserted.rows[0] });
    },
  );

  app.delete(
    '/settings/ip-allowlist/:id',
    { preHandler: [requireAuth, requirePermission('settings:security_write')] },
    async (req) => {
      const { id } = req.params as { id: string };
      await pgPool.query(
        `delete from public.ip_allowlist where id = $1 and account_id = $2`,
        [id, req.auth!.accountId!],
      );
      return { ok: true };
    },
  );

  // 6. LANGUAGE, CURRENCY & TIMEZONE
  app.get(
    '/settings/preferences',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const [acctRes, ledgerRes] = await Promise.all([
        pgPool.query(
          `select currency, default_timezone, default_language from public.accounts where id = $1`,
          [accountId],
        ),
        pgPool.query(
          `select exists(select 1 from public.ledger_entries where account_id = $1) as locked`,
          [accountId],
        ),
      ]);
      const acct = acctRes.rows[0];
      return {
        preferences: {
          currency: acct.currency,
          defaultTimezone: acct.default_timezone,
          defaultLanguage: acct.default_language,
          currencyLocked: Boolean(ledgerRes.rows[0].locked),
        },
      };
    },
  );

  app.patch(
    '/settings/preferences',
    { preHandler: [requireAuth, requirePermission('settings:brand_write')] },
    async (req, reply) => {
      const parsed = preferencesPatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid preferences' } });
      }
      const accountId = req.auth!.accountId!;
      const body = parsed.data;

      if (body.currency) {
        const ledgerRes = await pgPool.query(
          `select exists(select 1 from public.ledger_entries where account_id = $1) as locked`,
          [accountId],
        );
        if (ledgerRes.rows[0].locked) {
          return reply.code(409).send({
            error: {
              code: 'CURRENCY_LOCKED',
              message: 'Default currency is locked once ledger entries exist for this account',
            },
          });
        }
      }

      const updated = await pgPool.query(
        `update public.accounts
         set default_timezone = coalesce($2, default_timezone),
             currency = coalesce($3, currency),
             default_language = coalesce($4, default_language)
         where id = $1
         returning currency, default_timezone, default_language`,
        [
          accountId,
          body.defaultTimezone ?? null,
          body.currency ? body.currency.toUpperCase() : null,
          body.defaultLanguage ?? null,
        ],
      );

      await writeSettingsAudit(
        accountId,
        req.auth!.userId,
        req.auth!.role,
        'settings.preferences.updated',
        'account',
        accountId,
        null,
        updated.rows[0],
        req.ip,
      );

      return {
        preferences: {
          currency: updated.rows[0].currency,
          defaultTimezone: updated.rows[0].default_timezone,
          defaultLanguage: updated.rows[0].default_language,
        },
      };
    },
  );

  // 7. FRAUD RULES & BLOCKLIST
  app.get(
    '/settings/fraud-rules',
    { preHandler: [requireAuth, requirePermission('settings:read')] },
    async (req) => {
      const accountId = req.auth!.accountId!;
      const [rulesRes, blocklistRes] = await Promise.all([
        pgPool.query(
          `select id, rule_type, enabled, weight, action, config, updated_at
           from public.fraud_rules
           where account_id = $1
           order by rule_type asc`,
          [accountId],
        ),
        pgPool.query(
          `select id, ip_or_cidr, reason, created_at
           from public.ip_blocklist
           where account_id = $1
           order by created_at desc
           limit 100`,
          [accountId],
        ),
      ]);
      return { rules: rulesRes.rows, blocklist: blocklistRes.rows };
    },
  );

  app.patch(
    '/settings/fraud-rules/:ruleType',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const { ruleType } = req.params as { ruleType: string };
      const parsed = fraudRulePatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid fraud rule update' } });
      }
      const accountId = req.auth!.accountId!;
      const updated = await pgPool.query(
        `insert into public.fraud_rules (account_id, rule_type, enabled, weight, action, config)
         values ($1, $2, coalesce($3, true), coalesce($4, 0.25), coalesce($5, 'flag'), coalesce($6::jsonb, '{}'::jsonb))
         on conflict (account_id, rule_type) do update
         set enabled = coalesce($3, public.fraud_rules.enabled),
             weight = coalesce($4, public.fraud_rules.weight),
             action = coalesce($5, public.fraud_rules.action),
             config = coalesce($6::jsonb, public.fraud_rules.config)
         returning id, rule_type, enabled, weight, action, config, updated_at`,
        [
          accountId,
          ruleType,
          parsed.data.enabled ?? null,
          parsed.data.weight ?? null,
          parsed.data.action ?? null,
          parsed.data.config ? JSON.stringify(parsed.data.config) : null,
        ],
      );
      return { rule: updated.rows[0] };
    },
  );

  app.post(
    '/settings/fraud-rules/blocklist',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const parsed = z.object({ ipOrCidr: z.string().min(3).max(64), reason: z.string().max(160).optional() }).safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid blocklist entry' } });
      }
      const accountId = req.auth!.accountId!;
      const inserted = await pgPool.query(
        `insert into public.ip_blocklist (account_id, ip_or_cidr, reason)
         values ($1, $2, $3)
         on conflict (account_id, ip_or_cidr) do update set reason = excluded.reason
         returning id, ip_or_cidr, reason, created_at`,
        [accountId, parsed.data.ipOrCidr.trim(), parsed.data.reason ?? 'Manual block'],
      );
      return reply.code(201).send({ entry: inserted.rows[0] });
    },
  );

  app.delete(
    '/settings/fraud-rules/blocklist/:id',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req) => {
      const { id } = req.params as { id: string };
      await pgPool.query(`delete from public.ip_blocklist where id = $1 and account_id = $2`, [
        id,
        req.auth!.accountId!,
      ]);
      return { ok: true };
    },
  );
}
