import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { enqueueMailOutbox } from '../db/scoped.js';
import { pgPool } from '../lib/clients.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { statsService } from '../services/stats.js';

const createSubPubSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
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

      // Strip revenueMinor, profitMinor, marginPct, epcMinor-based-on-revenue on the server
      return {
        rows: res.rows.map((r) => ({
          dimensions: r.dimensions,
          clicks: r.clicks,
          conversions: r.conversions,
          cr: r.cr,
          epcMinor: r.clicks > 0 ? Math.round(r.payoutMinor / r.clicks) : 0,
          earningsMinor: r.payoutMinor,
        })),
        totals: {
          clicks: res.totals.clicks,
          conversions: res.totals.conversions,
          cr: res.totals.cr,
          epcMinor: res.totals.clicks > 0 ? Math.round(res.totals.payoutMinor / res.totals.clicks) : 0,
          earningsMinor: res.totals.payoutMinor,
        },
      };
    },
  );

  app.get(
    '/partner/sub-publishers',
    { preHandler: [requireAuth, requirePermission('partner:sub_publishers')] },
    async (req) => {
      const auth = req.auth!;
      const { data } = await supabaseAdmin
        .from('publishers')
        .select('id, public_id, display_code, name, email, status, last_active_at')
        .eq('account_id', auth.accountId!)
        .eq('parent_publisher_id', auth.publisherId!)
        .order('created_at', { ascending: false });
      return { data: data ?? [] };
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
      const tempPw = crypto.randomBytes(24).toString('hex');
      const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPw,
        email_confirm: false,
        app_metadata: { account_id: auth.accountId, role: 'sub_publisher' },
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
        status: 'pending',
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
          status: 'pending',
        })
        .select('*')
        .single();
      if (subErr) throw subErr;

      await supabaseAdmin.from('users').update({ publisher_id: subPub.id }).eq('id', createdAuth.user.id);

      const inviteToken = crypto.randomBytes(24).toString('hex');
      await enqueueMailOutbox({
        accountId: auth.accountId!,
        toEmail: email,
        subject: 'Sub-publisher invite to Brand Analytics',
        body: `Accept invite: ${env.corsOrigin}/accept-invite?token=${inviteToken}`,
        meta: { type: 'publisher_invite', userId: createdAuth.user.id, publisherId: subPub.id, inviteToken, used: false },
      });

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
