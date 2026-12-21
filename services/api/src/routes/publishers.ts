import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { loadJose } from '../lib/jose.js';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { enqueueMailOutbox, writeAuditLog } from '../db/scoped.js';
import { pgPool, redis } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { statsService } from '../services/stats.js';

const jwtSecretKey = new TextEncoder().encode(env.supabaseJwtSecret);

const createPublisherSchema = z.object({
  name: z.string().min(2).max(120),
  company: z.string().max(120).default(''),
  email: z.string().email(),
  password: z.string().min(8).max(128).optional().or(z.literal('')),
  type: z.enum(['publisher', 'sub_publisher']).default('publisher'),
  parentPublisherId: z.string().uuid().nullable().optional(),
  canAddSubPublishers: z.boolean().default(false),
  defaultPostbackUrl: z.string().max(500).default(''),
  notes: z.string().max(2000).default(''),
  tags: z.array(z.string()).default([]),
  offerIds: z.array(z.string().uuid()).default([]),
  assignAllActive: z.boolean().default(false),
});

const payoutRateSchema = z.object({
  rates: z.array(
    z.object({
      offerId: z.string().uuid(),
      payoutOverrideMinor: z.number().int().min(0).nullable(),
    }),
  ),
});

export async function publisherRoutes(app: FastifyInstance) {
  app.get(
    '/publishers',
    { preHandler: [requireAuth, requirePermission('publishers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });
      }
      const q = req.query as {
        page?: string;
        pageSize?: string;
        q?: string;
        status?: string;
        type?: string;
        from?: string;
        to?: string;
      };
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));

      const [allC, actC, pendC, pauseC] = await Promise.all([
        supabaseAdmin.from('publishers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId),
        supabaseAdmin.from('publishers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'active'),
        supabaseAdmin.from('publishers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'pending'),
        supabaseAdmin.from('publishers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'paused'),
      ]);

      let query = supabaseAdmin
        .from('publishers')
        .select('*', { count: 'exact' })
        .eq('account_id', auth.accountId)
        .order('created_at', { ascending: false });

      if (q.status && q.status !== 'all') query = query.eq('status', q.status);
      if (q.type) query = query.eq('type', q.type);
      if (q.q) query = query.or(`name.ilike.%${q.q}%,company.ilike.%${q.q}%,email.ilike.%${q.q}%,display_code.ilike.%${q.q}%`);

      const fromIdx = (page - 1) * pageSize;
      const { data, error, count } = await query.range(fromIdx, fromIdx + pageSize - 1);
      if (error) throw error;

      const rows = data ?? [];
      const ids = rows.map((r) => r.id);
      const rollups = await statsService.getPublisherRollups(auth.accountId, ids, {
        from: q.from,
        to: q.to,
      });

      const balances: Record<string, number> = {};
      if (ids.length > 0) {
        const balRes = await pgPool.query(
          `select publisher_id, coalesce(sum(amount_minor), 0)::int as balance
           from public.ledger_entries
           where account_id = $1 and publisher_id = any($2::uuid[])
           group by publisher_id`,
          [auth.accountId, ids],
        );
        for (const r of balRes.rows) {
          balances[r.publisher_id] = Number(r.balance ?? 0);
        }
      }

      const fiveMinAgo = Date.now() - 5 * 60 * 1000;
      return {
        data: rows.map((r) => ({
          ...r,
          balanceMinor: balances[r.id] ?? 0,
          metrics: rollups[r.id],
          online: r.last_active_at ? new Date(r.last_active_at).getTime() >= fiveMinAgo : false,
        })),
        tabCounts: {
          all: allC.count ?? 0,
          active: actC.count ?? 0,
          pending: pendC.count ?? 0,
          paused: pauseC.count ?? 0,
        },
        page,
        pageSize,
        total: count ?? 0,
      };
    },
  );

  app.post(
    '/publishers',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = createPublisherSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid publisher fields', fields: parsed.error.flatten().fieldErrors },
        });
      }

      // 1. Check plan publisherLimit
      const { data: acct } = await supabaseAdmin
        .from('accounts')
        .select('id, plan_id, plans(publisher_limit, name)')
        .eq('id', auth.accountId!)
        .single();
      const planObj = acct?.plans as unknown as { publisher_limit?: number | null; name?: string } | null;
      const limit = planObj?.publisher_limit ?? null;
      if (limit !== null) {
        const { count: pubCount } = await supabaseAdmin
          .from('publishers')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', auth.accountId!);
        if ((pubCount ?? 0) >= limit) {
          return reply.code(403).send({
            error: {
              code: 'PLAN_LIMIT_REACHED',
              message: `Publisher limit (${limit}) reached on your ${planObj?.name ?? 'current'} plan.`,
            },
          });
        }
      }

      // 2. Duplicate email check within account
      const email = parsed.data.email.trim().toLowerCase();
      const { data: dup } = await supabaseAdmin
        .from('publishers')
        .select('id')
        .eq('account_id', auth.accountId!)
        .eq('email', email)
        .maybeSingle();
      if (dup) {
        return reply.code(409).send({
          error: { code: 'DUPLICATE_EMAIL', message: 'A publisher with this email already exists' },
        });
      }

      // 3. Create Supabase Auth user (active if password set by admin, otherwise pending invite)
      const explicitPw = parsed.data.password?.trim() || '';
      const hasExplicitPw = explicitPw.length >= 8;
      const tempPw = hasExplicitPw ? explicitPw : crypto.randomBytes(24).toString('hex');
      const initialStatus = hasExplicitPw ? 'active' : 'pending';

      const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPw,
        email_confirm: hasExplicitPw,
        app_metadata: { account_id: auth.accountId, user_role: parsed.data.type },
        user_metadata: { name: parsed.data.name },
      });
      if (authErr || !createdAuth.user) {
        return reply.code(400).send({
          error: { code: 'USER_CREATE_FAILED', message: authErr?.message ?? 'Unable to create auth user' },
        });
      }

      await supabaseAdmin.from('users').insert({
        id: createdAuth.user.id,
        account_id: auth.accountId!,
        email,
        name: parsed.data.name,
        role: parsed.data.type,
        status: initialStatus,
      });

      const { count: totalPubs } = await supabaseAdmin
        .from('publishers')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', auth.accountId!);
      const displayCode = `PUB-${200 + (totalPubs ?? 0) + 1}`;

      const { data: pub, error: pubErr } = await supabaseAdmin
        .from('publishers')
        .insert({
          account_id: auth.accountId!,
          user_id: createdAuth.user.id,
          public_id: nanoid(12),
          display_code: displayCode,
          name: parsed.data.name,
          company: parsed.data.company,
          email,
          type: parsed.data.type,
          parent_publisher_id: parsed.data.parentPublisherId ?? null,
          status: initialStatus,
          can_add_sub_publishers: parsed.data.canAddSubPublishers,
          default_postback_url: parsed.data.defaultPostbackUrl,
          notes: parsed.data.notes,
          tags: parsed.data.tags,
        })
        .select('*')
        .single();
      if (pubErr || !pub) throw pubErr ?? new Error('Publisher insert failed');

      await supabaseAdmin.from('users').update({ publisher_id: pub.id }).eq('id', createdAuth.user.id);

      // Assign offers
      let offerIdsToAssign = parsed.data.offerIds;
      if (parsed.data.assignAllActive) {
        const { data: activeOffers } = await supabaseAdmin
          .from('offers')
          .select('id')
          .eq('account_id', auth.accountId!)
          .eq('status', 'active');
        offerIdsToAssign = (activeOffers ?? []).map((o) => o.id);
      }
      if (offerIdsToAssign.length > 0) {
        await supabaseAdmin.from('offer_assignments').upsert(
          offerIdsToAssign.map((oid) => ({
            account_id: auth.accountId!,
            offer_id: oid,
            publisher_id: pub.id,
            status: 'approved',
          })),
          { onConflict: 'offer_id,publisher_id' },
        );
      }

      if (!hasExplicitPw) {
        const inviteToken = crypto.randomBytes(24).toString('hex');
        const inviteLink = `${env.corsOrigin}/accept-invite?token=${inviteToken}`;
        await enqueueMailOutbox({
          accountId: auth.accountId!,
          toEmail: email,
          subject: 'You are invited to Brand Analytics Partner Portal',
          body: `Accept your invite: ${inviteLink}`,
          meta: { type: 'publisher_invite', userId: createdAuth.user.id, publisherId: pub.id, inviteToken, used: false },
        });
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher.created',
        entityType: 'publisher',
        entityId: pub.id,
        after: pub,
        ip: req.ip,
      });

      return reply.code(201).send({ publisher: pub });
    },
  );

  app.get(
    '/publishers/:id',
    { preHandler: [requireAuth, requirePermission('publishers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };

      const { data: pub } = await supabaseAdmin
        .from('publishers')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!pub) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });

      const [rollups, subPubs, assignments, recentConvs, balRes] = await Promise.all([
        statsService.getPublisherRollups(auth.accountId!, [id], {}),
        supabaseAdmin
          .from('publishers')
          .select('id, display_code, name, email, status, last_active_at')
          .eq('account_id', auth.accountId!)
          .eq('parent_publisher_id', id),
        supabaseAdmin
          .from('offer_assignments')
          .select('offer_id, status, payout_override_minor, offers(id, display_code, name, payout_minor, revenue_minor, currency)')
          .eq('account_id', auth.accountId!)
          .eq('publisher_id', id),
        supabaseAdmin
          .from('conversions')
          .select('id, click_id, status, payout_minor, currency, at')
          .eq('account_id', auth.accountId!)
          .eq('publisher_id', id)
          .order('at', { ascending: false })
          .limit(20),
        pgPool.query(
          `select coalesce(sum(amount_minor), 0)::int as balance
           from public.ledger_entries where account_id = $1 and publisher_id = $2`,
          [auth.accountId, id],
        ),
      ]);

      return {
        publisher: pub,
        balanceMinor: Number(balRes.rows[0]?.balance ?? 0),
        stats7d: rollups[id],
        subPublishers: subPubs.data ?? [],
        payoutRates: assignments.data ?? [],
        recentConversions: recentConvs.data ?? [],
      };
    },
  );

  app.patch(
    '/publishers/:id',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = req.body as { status?: string; notes?: string; canAddSubPublishers?: boolean };

      const { data: before } = await supabaseAdmin
        .from('publishers')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!before) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });

      const patch: Record<string, unknown> = {};
      if (body.status && ['active', 'pending', 'paused'].includes(body.status)) patch.status = body.status;
      if (body.notes !== undefined) patch.notes = body.notes;
      if (body.canAddSubPublishers !== undefined) patch.can_add_sub_publishers = body.canAddSubPublishers;

      const { data: updated } = await supabaseAdmin
        .from('publishers')
        .update(patch)
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .single();

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher.updated',
        entityType: 'publisher',
        entityId: id,
        before,
        after: updated,
        ip: req.ip,
      });

      return { publisher: updated };
    },
  );

  app.delete(
    '/publishers/:id',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: updated } = await supabaseAdmin
        .from('publishers')
        .update({ status: 'paused' })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!updated) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher.soft_deleted',
        entityType: 'publisher',
        entityId: id,
        after: updated,
        ip: req.ip,
      });
      return { ok: true };
    },
  );

  app.put(
    '/publishers/:id/payout-rates',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const parsed = payoutRateSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payout rates' } });
      }

      const { data: pub } = await supabaseAdmin
        .from('publishers')
        .select('id')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!pub) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });

      await redis.connect().catch(() => undefined);
      for (const r of parsed.data.rates) {
        await supabaseAdmin.from('offer_assignments').upsert(
          {
            account_id: auth.accountId!,
            offer_id: r.offerId,
            publisher_id: id,
            status: 'approved',
            payout_override_minor: r.payoutOverrideMinor,
          },
          { onConflict: 'offer_id,publisher_id' },
        );
        await redis.del(`rules:assign:${r.offerId}:${id}`).catch(() => undefined);
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher.payout_rates_updated',
        entityType: 'publisher',
        entityId: id,
        after: { rates: parsed.data.rates },
        ip: req.ip,
      });

      return { ok: true };
    },
  );

  app.post(
    '/publishers/:id/login-as',
    { preHandler: [requireAuth, requirePermission('publishers:impersonate')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };

      const { data: pub } = await supabaseAdmin
        .from('publishers')
        .select('id, user_id, email, name, type')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!pub || !pub.user_id) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher user not found' } });
      }

      const { SignJWT } = await loadJose();
      const impersonationToken = await new SignJWT({
        sub: pub.user_id,
        email: pub.email,
        role: 'authenticated',
        aal: 'aal2',
        account_id: auth.accountId,
        user_role: pub.type,
        impersonated_by: auth.email,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(jwtSecretKey);

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher.impersonated',
        entityType: 'publisher',
        entityId: id,
        after: { publisherEmail: pub.email, impersonatedBy: auth.email },
        ip: req.ip,
      });

      return {
        accessToken: impersonationToken,
        user: {
          id: pub.user_id,
          email: pub.email,
          name: pub.name,
          role: pub.type,
          accountId: auth.accountId,
          publisherId: pub.id,
          totpEnabled: false,
        },
        impersonatedBy: auth.email,
      };
    },
  );
}
