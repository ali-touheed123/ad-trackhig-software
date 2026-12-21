import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { loadJose } from '../lib/jose.js';
import { enqueueMailOutbox } from '../db/scoped.js';
import { clickhouse, pgPool } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { statsService } from '../services/stats.js';

const jwtSecretKey = new TextEncoder().encode(env.supabaseJwtSecret);

const createSubPubSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128).optional().or(z.literal('')),
});

const partnerProfileSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  defaultPostbackUrl: z.string().max(500).optional(),
  newPassword: z.string().min(8).max(128).optional().or(z.literal('')),
});

export async function partnerRoutes(app: FastifyInstance) {
  app.get(
    '/partner/home',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId || !auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }

      const q = req.query as { days?: string; tz?: string };
      const days = [7, 14, 30].includes(Number(q.days)) ? Number(q.days) : 7;
      const tz = q.tz || 'America/New_York';
      const today = new Date().toISOString().slice(0, 10);
      const from = new Date(Date.now() - (days - 1) * 86400_000).toISOString().slice(0, 10);
      const monthStart = `${today.slice(0, 7)}-01`;

      const [todayStats, monthStats, trendStats, pendRes, paidRes, pubRow, offersRes] = await Promise.all([
        statsService.query({
          accountId: auth.accountId,
          groupBy: [],
          metrics: ['clicks', 'conversions', 'payoutMinor'],
          from: today,
          to: today,
          tz,
          filters: { publisherId: auth.publisherId },
        }),
        statsService.query({
          accountId: auth.accountId,
          groupBy: [],
          metrics: ['payoutMinor'],
          from: monthStart,
          to: today,
          tz,
          filters: { publisherId: auth.publisherId },
        }),
        statsService.query({
          accountId: auth.accountId,
          groupBy: ['date'],
          metrics: ['clicks', 'conversions', 'payoutMinor'],
          from,
          to: today,
          tz,
          filters: { publisherId: auth.publisherId },
        }),
        pgPool.query(
          `select coalesce(sum(payout_minor), 0)::int as pending from public.conversions where publisher_id = $1 and status = 'pending'`,
          [auth.publisherId],
        ),
        pgPool.query(
          `select coalesce(sum(abs(amount_minor)), 0)::int as paid from public.ledger_entries where publisher_id = $1 and type = 'payout'`,
          [auth.publisherId],
        ),
        supabaseAdmin
          .from('publishers')
          .select('public_id, can_add_sub_publishers')
          .eq('id', auth.publisherId)
          .single(),
        supabaseAdmin
          .from('offers')
          .select('id, public_id, display_code, name, vertical, countries, devices, payout_minor, currency, access_mode, domains(name)')
          .eq('account_id', auth.accountId)
          .eq('status', 'active')
          .order('payout_minor', { ascending: false })
          .limit(6),
      ]);

      return {
        earnings: {
          todayMinor: todayStats.totals.payoutMinor,
          thisMonthMinor: monthStats.totals.payoutMinor,
          pendingMinor: Number(pendRes.rows[0]?.pending ?? 0),
          paidMinor: Number(paidRes.rows[0]?.paid ?? 0),
        },
        trend: trendStats.rows.map((r) => ({
          bucket: r.dimensions.date ?? '',
          clicks: r.clicks,
          conversions: r.conversions,
          earningsMinor: r.payoutMinor,
        })),
        publisherPublicId: pubRow.data?.public_id ?? '',
        canAddSubPublishers: Boolean(pubRow.data?.can_add_sub_publishers),
        recommendedOffers: (offersRes.data ?? []).map((o) => {
          const dom = o.domains as unknown as { name?: string } | null;
          return {
            id: o.id,
            publicId: o.public_id,
            displayCode: o.display_code,
            name: o.name,
            vertical: o.vertical,
            countries: o.countries,
            devices: o.devices,
            payoutMinor: o.payout_minor,
            currency: o.currency,
            accessMode: o.access_mode,
            trackingHost: dom?.name ?? 'track.localhost',
          };
        }),
      };
    },
  );

  app.get(
    '/partner/offers',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId || !auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }
      const q = req.query as { q?: string; vertical?: string; country?: string; access?: string };

      let query = supabaseAdmin
        .from('offers')
        .select('id, public_id, display_code, name, vertical, countries, devices, payout_minor, currency, caps, access_mode, description, domains(name)')
        .eq('account_id', auth.accountId)
        .eq('status', 'active')
        .order('created_at', { ascending: false });

      if (q.vertical) query = query.eq('vertical', q.vertical);
      if (q.country) query = query.contains('countries', [q.country.toUpperCase()]);
      if (q.q) query = query.or(`name.ilike.%${q.q}%,display_code.ilike.%${q.q}%`);

      const [{ data: offers, error }, { data: assigns }, { data: pubRow }] = await Promise.all([
        query.limit(100),
        supabaseAdmin
          .from('offer_assignments')
          .select('offer_id, status, payout_override_minor')
          .eq('account_id', auth.accountId)
          .eq('publisher_id', auth.publisherId),
        supabaseAdmin
          .from('publishers')
          .select('public_id')
          .eq('id', auth.publisherId)
          .single(),
      ]);
      if (error) throw error;

      const assignMap = new Map((assigns ?? []).map((a) => [a.offer_id, a]));
      let items = (offers ?? []).map((o) => {
        const assign = assignMap.get(o.id);
        const dom = o.domains as unknown as { name?: string } | null;
        const accessStatus =
          assign?.status === 'approved'
            ? 'approved'
            : assign?.status === 'requested'
              ? 'requested'
              : o.access_mode === 'open'
                ? 'approved'
                : 'approval_required';

        return {
          id: o.id,
          publicId: o.public_id,
          displayCode: o.display_code,
          name: o.name,
          vertical: o.vertical,
          countries: o.countries,
          devices: o.devices,
          payoutMinor: assign?.payout_override_minor ?? o.payout_minor,
          currency: o.currency,
          caps: o.caps,
          description: o.description,
          accessStatus,
          trackingHost: dom?.name ?? 'track.localhost',
        };
      });

      if (q.access === 'approved') items = items.filter((i) => i.accessStatus === 'approved');
      else if (q.access === 'approval_required') items = items.filter((i) => i.accessStatus !== 'approved');

      return { data: items, publisherPublicId: pubRow?.public_id ?? '' };
    },
  );

  app.post(
    '/partner/offers/:id/request-access',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (auth.role === 'sub_publisher') {
        return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Sub-publishers cannot request access' } });
      }
      const { id } = req.params as { id: string };
      const { data: offer } = await supabaseAdmin
        .from('offers')
        .select('id')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!offer) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      await supabaseAdmin.from('offer_assignments').upsert(
        {
          account_id: auth.accountId!,
          offer_id: id,
          publisher_id: auth.publisherId!,
          status: 'requested',
        },
        { onConflict: 'offer_id,publisher_id' },
      );
      return { ok: true, status: 'requested' };
    },
  );

  app.get(
    '/partner/reports',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId || !auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }
      const q = req.query as { from?: string; to?: string; tz?: string; groupBy?: string };
      const today = new Date().toISOString().slice(0, 10);
      const from = q.from || new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
      const to = q.to || today;
      const tz = q.tz || 'America/New_York';
      const dim = ['date', 'offer', 'country', 'sub1'].includes(q.groupBy ?? '') ? q.groupBy! : 'date';

      const res = await statsService.query({
        accountId: auth.accountId,
        groupBy: [dim],
        metrics: ['clicks', 'conversions', 'cr', 'payoutMinor'],
        from,
        to,
        tz,
        filters: { publisherId: auth.publisherId },
      });

      const splitMap = new Map<string, { approved: number; unchecked: number }>();
      let totalApproved = 0;
      let totalUnchecked = 0;
      if (dim === 'offer' || dim === 'date') {
        const expr = dim === 'offer' ? 'offer_id::text' : "to_char(at at time zone $5, 'YYYY-MM-DD')";
        const params: unknown[] = [auth.accountId, auth.publisherId, from, `${to}T23:59:59.999Z`];
        if (dim === 'date') params.push(tz);
        const convRes = await pgPool
          .query(
            `select ${expr} as dim_key,
                    count(*) filter (where status = 'approved')::int as approved,
                    count(*) filter (where status = 'pending')::int as unchecked
             from public.conversions
             where account_id = $1 and publisher_id = $2 and at >= $3::timestamptz and at <= $4::timestamptz
             group by 1`,
            params,
          )
          .catch(() => ({ rows: [] }));
        for (const r of convRes.rows) {
          const app = Number(r.approved ?? 0);
          const unchk = Number(r.unchecked ?? 0);
          splitMap.set(String(r.dim_key ?? ''), { approved: app, unchecked: unchk });
          totalApproved += app;
          totalUnchecked += unchk;
        }
      }

      const totalConvs = Math.max(1, Number(res.totals.conversions ?? 0));
      // Strip revenueMinor, profitMinor, marginPct, epcMinor-based-on-revenue on the server
      return {
        rows: res.rows.map((r) => {
          const split = splitMap.get(String(r.dimensions[dim] ?? ''));
          return {
            dimensions: r.dimensions,
            clicks: r.clicks,
            conversions: r.conversions,
            approvedConversions: split?.approved ?? r.conversions,
            uncheckedConversions: split?.unchecked ?? 0,
            sharePct: res.totals.conversions > 0 ? Math.round((r.conversions / totalConvs) * 1000) / 10 : 0,
            cr: r.cr,
            epcMinor: r.clicks > 0 ? Math.round(r.payoutMinor / r.clicks) : 0,
            earningsMinor: r.payoutMinor,
          };
        }),
        totals: {
          clicks: res.totals.clicks,
          conversions: res.totals.conversions,
          approvedConversions: totalApproved || res.totals.conversions,
          uncheckedConversions: totalUnchecked,
          cr: res.totals.cr,
          epcMinor: res.totals.clicks > 0 ? Math.round(res.totals.payoutMinor / res.totals.clicks) : 0,
          earningsMinor: res.totals.payoutMinor,
        },
      };
    },
  );

  app.get(
    '/partner/clicks',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId || !auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }
      const q = req.query as {
        offerId?: string;
        country?: string;
        device?: string;
        status?: string;
        from?: string;
        to?: string;
      };
      const params: unknown[] = [auth.accountId, auth.publisherId];
      const conds = ['account_id = $1', 'publisher_id = $2'];
      if (q.offerId) {
        params.push(q.offerId);
        conds.push(`offer_id = $${params.length}`);
      }
      if (q.country) {
        params.push(q.country.toUpperCase());
        conds.push(`country = $${params.length}`);
      }
      if (q.device) {
        params.push(q.device);
        conds.push(`device = $${params.length}`);
      }
      if (q.status) {
        params.push(q.status);
        conds.push(`status = $${params.length}`);
      }
      if (q.from) {
        params.push(q.from);
        conds.push(`at >= $${params.length}::timestamptz`);
      }
      if (q.to) {
        params.push(`${q.to}T23:59:59.999Z`);
        conds.push(`at <= $${params.length}::timestamptz`);
      }

      if (process.env.CLICKHOUSE_URL) {
        try {
          const chConds = ['account_id = {accountId:String}', 'publisher_id = {publisherId:String}'];
          const chParams: Record<string, unknown> = { accountId: auth.accountId, publisherId: auth.publisherId };
          if (q.offerId) { chConds.push('offer_id = {offerId:String}'); chParams.offerId = q.offerId; }
          if (q.country) { chConds.push('country = {country:String}'); chParams.country = q.country.toUpperCase(); }
          if (q.device) { chConds.push('device = {device:String}'); chParams.device = q.device; }
          if (q.status) { chConds.push('status = {status:String}'); chParams.status = q.status; }
          if (q.from) { chConds.push('at >= parseDateTime64BestEffort({from:String})'); chParams.from = q.from; }
          if (q.to) { chConds.push('at <= parseDateTime64BestEffort({to:String})'); chParams.to = `${q.to}T23:59:59.999Z`; }
          const rs = await clickhouse.query({
            query: `SELECT click_id, offer_id, at, IPv6NumToString(ip) AS ip, country, device, os, browser, status
                    FROM brand_analytics.click_events WHERE ${chConds.join(' AND ')}
                    ORDER BY at DESC LIMIT 50`,
            query_params: chParams,
            format: 'JSONEachRow',
          });
          return { data: await rs.json() };
        } catch {
          // fallback to Postgres
        }
      }

      const pgRes = await pgPool
        .query(
          `select click_id, offer_id, at, ip, country, device, os, browser, status
           from public.click_events
           where ${conds.join(' and ')}
           order by at desc
           limit 50`,
          params,
        )
        .catch(() => ({ rows: [] }));
      return { data: pgRes.rows };
    },
  );

  app.get(
    '/partner/conversions',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId || !auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }
      const q = req.query as { offerId?: string; status?: string };
      let query = supabaseAdmin
        .from('conversions')
        .select('id, click_id, status, payout_minor, currency, at, offers(name, display_code)')
        .eq('account_id', auth.accountId)
        .eq('publisher_id', auth.publisherId)
        .order('at', { ascending: false })
        .limit(50);
      if (q.offerId) query = query.eq('offer_id', q.offerId);
      if (q.status) query = query.eq('status', q.status);
      const { data, error } = await query;
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.get(
    '/partner/profile',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }
      const { data } = await supabaseAdmin
        .from('publishers')
        .select('id, display_code, name, email, default_postback_url, type')
        .eq('id', auth.publisherId)
        .single();
      return { profile: data };
    },
  );

  app.patch(
    '/partner/profile',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = partnerProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid profile data' } });
      }
      const patch: Record<string, unknown> = {};
      if (parsed.data.name) patch.name = parsed.data.name;
      if (parsed.data.defaultPostbackUrl !== undefined) patch.default_postback_url = parsed.data.defaultPostbackUrl;

      if (Object.keys(patch).length > 0) {
        await supabaseAdmin.from('publishers').update(patch).eq('id', auth.publisherId!);
        if (parsed.data.name) {
          await supabaseAdmin.from('users').update({ name: parsed.data.name }).eq('id', auth.userId);
        }
      }
      if (parsed.data.newPassword && parsed.data.newPassword.length >= 8) {
        const { error: pwErr } = await supabaseAdmin.auth.admin.updateUserById(auth.userId, {
          password: parsed.data.newPassword,
        });
        if (pwErr) {
          return reply.code(400).send({ error: { code: 'PASSWORD_UPDATE_FAILED', message: pwErr.message } });
        }
      }
      return { ok: true };
    },
  );

  app.get(
    '/partner/sub-publishers',
    { preHandler: [requireAuth, requirePermission('partner:sub_publishers')] },
    async (req) => {
      const auth = req.auth!;
      const { data } = await supabaseAdmin
        .from('publishers')
        .select('id, public_id, display_code, name, email, status, last_active_at, created_at')
        .eq('account_id', auth.accountId!)
        .eq('parent_publisher_id', auth.publisherId!)
        .order('created_at', { ascending: false });
      return { data: data ?? [] };
    },
  );

  app.patch(
    '/partner/sub-publishers/:id',
    { preHandler: [requireAuth, requirePermission('partner:sub_publishers')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as { status?: 'active' | 'paused' };
      if (body.status !== 'active' && body.status !== 'paused') {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid status' } });
      }
      const { data, error } = await supabaseAdmin
        .from('publishers')
        .update({ status: body.status })
        .eq('account_id', auth.accountId!)
        .eq('parent_publisher_id', auth.publisherId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error || !data) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Sub-publisher not found' } });
      if (data.user_id) {
        await supabaseAdmin.from('users').update({ status: body.status }).eq('id', data.user_id);
      }
      return { subPublisher: data };
    },
  );

  app.post(
    '/partner/sub-publishers/:id/login-as',
    { preHandler: [requireAuth, requirePermission('partner:sub_publishers')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: subPub } = await supabaseAdmin
        .from('publishers')
        .select('id, user_id, email, name, type')
        .eq('account_id', auth.accountId!)
        .eq('parent_publisher_id', auth.publisherId!)
        .eq('id', id)
        .maybeSingle();
      if (!subPub || !subPub.user_id) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Sub-publisher user not found' } });
      }
      const { SignJWT } = await loadJose();
      const accessToken = await new SignJWT({
        sub: subPub.user_id,
        email: subPub.email,
        role: 'authenticated',
        aal: 'aal2',
        account_id: auth.accountId,
        user_role: 'sub_publisher',
        impersonated_by: auth.email,
      })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(jwtSecretKey);
      return { accessToken };
    },
  );

  app.post(
    '/partner/sub-publishers',
    { preHandler: [requireAuth, requirePermission('partner:sub_publishers')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { data: parent } = await supabaseAdmin
        .from('publishers')
        .select('id, can_add_sub_publishers')
        .eq('id', auth.publisherId!)
        .single();
      if (!parent?.can_add_sub_publishers) {
        return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Sub-publisher creation is not enabled for your account' } });
      }

      const parsed = createSubPubSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid sub-publisher fields' } });
      }
      const email = parsed.data.email.trim().toLowerCase();
      const explicitPw = parsed.data.password?.trim() || '';
      const hasExplicitPw = explicitPw.length >= 8;
      const tempPw = hasExplicitPw ? explicitPw : crypto.randomBytes(24).toString('hex');
      const initialStatus = hasExplicitPw ? 'active' : 'pending';

      const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPw,
        email_confirm: hasExplicitPw,
        app_metadata: { account_id: auth.accountId, user_role: 'sub_publisher' },
        user_metadata: { name: parsed.data.name },
      });
      if (authErr || !createdAuth.user) {
        return reply.code(400).send({ error: { code: 'USER_CREATE_FAILED', message: authErr?.message ?? 'Failed' } });
      }

      await supabaseAdmin.from('users').insert({
        id: createdAuth.user.id,
        account_id: auth.accountId!,
        email,
        name: parsed.data.name,
        role: 'sub_publisher',
        status: initialStatus,
      });

      const { count } = await supabaseAdmin
        .from('publishers')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', auth.accountId!);

      const { data: subPub, error: subErr } = await supabaseAdmin
        .from('publishers')
        .insert({
          account_id: auth.accountId!,
          user_id: createdAuth.user.id,
          public_id: nanoid(12),
          display_code: `PUB-${200 + (count ?? 0) + 1}`,
          name: parsed.data.name,
          email,
          type: 'sub_publisher',
          parent_publisher_id: auth.publisherId!,
          status: initialStatus,
        })
        .select('*')
        .single();
      if (subErr) throw subErr;

      await supabaseAdmin.from('users').update({ publisher_id: subPub.id }).eq('id', createdAuth.user.id);

      if (!hasExplicitPw) {
        const inviteToken = crypto.randomBytes(24).toString('hex');
        await enqueueMailOutbox({
          accountId: auth.accountId!,
          toEmail: email,
          subject: 'Sub-publisher invite to Brand Analytics',
          body: `Accept invite: ${env.corsOrigin}/accept-invite?token=${inviteToken}`,
          meta: { type: 'publisher_invite', userId: createdAuth.user.id, publisherId: subPub.id, inviteToken, used: false },
        });
      }

      return reply.code(201).send({ subPublisher: subPub });
    },
  );

  app.get(
    '/partner/notifications',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req) => {
      const auth = req.auth!;
      const [{ data: notifs }, { data: receipts }] = await Promise.all([
        supabaseAdmin
          .from('notifications')
          .select('id, heading, body, sent_at, created_at')
          .eq('account_id', auth.accountId!)
          .order('created_at', { ascending: false })
          .limit(30),
        supabaseAdmin
          .from('notification_receipts')
          .select('notification_id, read_at')
          .eq('publisher_id', auth.publisherId!),
      ]);

      const readSet = new Set((receipts ?? []).map((r) => r.notification_id));
      const items = (notifs ?? []).map((n) => ({ ...n, read: readSet.has(n.id) }));
      return {
        data: items,
        unreadCount: items.filter((i) => !i.read).length,
      };
    },
  );

  app.post(
    '/partner/notifications/:id/read',
    { preHandler: [requireAuth, requirePermission('partner:portal')] },
    async (req) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      await supabaseAdmin.from('notification_receipts').upsert(
        {
          account_id: auth.accountId!,
          notification_id: id,
          publisher_id: auth.publisherId!,
        },
        { onConflict: 'notification_id,publisher_id' },
      );
      return { ok: true };
    },
  );
}
