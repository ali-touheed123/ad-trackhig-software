import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { offerBulkSchema, offerInputSchema } from '@brand-analytics/shared';
import { writeAuditLog } from '../db/scoped.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { statsService } from '../services/stats.js';

function mapOfferToDb(input: ReturnType<typeof offerInputSchema.parse>) {
  return {
    name: input.name,
    status: input.status,
    network_id: input.networkId ?? null,
    domain_id: input.domainId ?? null,
    tags: input.tags,
    vertical: input.vertical,
    countries: input.countries,
    states: input.states,
    devices: input.devices,
    os: input.os,
    browsers: input.browsers,
    default_url: input.defaultUrl,
    device_urls: input.deviceUrls,
    override_per_device: input.overridePerDevice,
    landing_pages: input.landingPages,
    revenue_minor: input.revenueMinor,
    payout_minor: input.payoutMinor,
    per_country_payouts: input.perCountryPayouts,
    currency: input.currency,
    timezone: input.timezone,
    days: input.days,
    expires_at: input.expiresAt ?? null,
    filters: input.filters,
    referrer: input.referrer,
    referral_params: input.referralParams,
    caps: input.caps,
    fallback_url: input.fallbackUrl ?? '',
    access_mode: input.accessMode,
    description: input.description,
  };
}

function parseCsvLines(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0]!.split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    return row;
  });
}

export async function offerRoutes(app: FastifyInstance) {
  app.get(
    '/offers',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }
      const q = req.query as {
        page?: string;
        pageSize?: string;
        q?: string;
        tab?: string;
        status?: string;
        networkId?: string;
        domainId?: string;
        country?: string;
        tag?: string;
        from?: string;
        to?: string;
      };
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));

      const nowIso = new Date().toISOString();
      const soonIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      // Compute tab counts across non-archived offers
      const [allC, activeC, expC, capC, pausedC] = await Promise.all([
        supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).neq('status', 'archived'),
        supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'active'),
        supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'active').gte('expires_at', nowIso).lte('expires_at', soonIso),
        supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'capped'),
        supabaseAdmin.from('offers').select('id', { count: 'exact', head: true }).eq('account_id', auth.accountId).eq('status', 'paused'),
      ]);

      let query = supabaseAdmin
        .from('offers')
        .select('*, networks(id, name, display_code), domains(id, name, status)', { count: 'exact' })
        .eq('account_id', auth.accountId)
        .neq('status', 'archived')
        .order('created_at', { ascending: false });

      if (q.tab === 'active') query = query.eq('status', 'active');
      else if (q.tab === 'capped') query = query.eq('status', 'capped');
      else if (q.tab === 'paused') query = query.eq('status', 'paused');
      else if (q.tab === 'expiring') {
        query = query.eq('status', 'active').gte('expires_at', nowIso).lte('expires_at', soonIso);
      }

      if (q.status) query = query.eq('status', q.status);
      if (q.networkId) query = query.eq('network_id', q.networkId);
      if (q.domainId) query = query.eq('domain_id', q.domainId);
      if (q.country) query = query.contains('countries', [q.country.toUpperCase()]);
      if (q.tag) query = query.contains('tags', [q.tag]);
      if (q.q) query = query.or(`name.ilike.%${q.q}%,display_code.ilike.%${q.q}%,public_id.ilike.%${q.q}%`);

      const fromIdx = (page - 1) * pageSize;
      const { data, error, count } = await query.range(fromIdx, fromIdx + pageSize - 1);
      if (error) throw error;

      const rows = data ?? [];
      const rollups = await statsService.getOfferRollups(
        auth.accountId,
        rows.map((r) => r.id),
        { from: q.from, to: q.to },
      );

      const { data: prefs } = await supabaseAdmin
        .from('user_preferences')
        .select('offers_columns')
        .eq('user_id', auth.userId)
        .maybeSingle();

      return {
        data: rows.map((r) => ({ ...r, metrics: rollups[r.id] })),
        tabCounts: {
          all: allC.count ?? 0,
          active: activeC.count ?? 0,
          expiring: expC.count ?? 0,
          capped: capC.count ?? 0,
          paused: pausedC.count ?? 0,
        },
        visibleColumns: prefs?.offers_columns ?? [],
        page,
        pageSize,
        total: count ?? 0,
      };
    },
  );

  app.put(
    '/offers/preferences',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req) => {
      const auth = req.auth!;
      const body = req.body as { columns?: string[] };
      const cols = Array.isArray(body.columns) ? body.columns : [];
      await supabaseAdmin.from('user_preferences').upsert(
        {
          user_id: auth.userId,
          account_id: auth.accountId,
          offers_columns: cols,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      return { ok: true, columns: cols };
    },
  );

  app.get(
    '/offers/:id',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: offer } = await supabaseAdmin
        .from('offers')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!offer) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      const { data: assignments } = await supabaseAdmin
        .from('offer_assignments')
        .select('publisher_id, status, payout_override_minor')
        .eq('account_id', auth.accountId!)
        .eq('offer_id', id);

      return {
        offer,
        publisherIds: (assignments ?? []).map((a) => a.publisher_id),
      };
    },
  );

  app.post(
    '/offers',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = offerInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid offer fields', fields: parsed.error.flatten().fieldErrors },
        });
      }

      const { count } = await supabaseAdmin
        .from('offers')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', auth.accountId!);
      const displayCode = `OFR-${1000 + (count ?? 0) + 1}`;

      const { data: inserted, error } = await supabaseAdmin
        .from('offers')
        .insert({
          account_id: auth.accountId!,
          public_id: nanoid(12),
          display_code: displayCode,
          ...mapOfferToDb(parsed.data),
        })
        .select('*')
        .single();
      if (error || !inserted) {
        return reply.code(400).send({ error: { code: 'CREATE_FAILED', message: error?.message ?? 'Create failed' } });
      }

      if (parsed.data.publisherIds?.length) {
        await supabaseAdmin.from('offer_assignments').insert(
          parsed.data.publisherIds.map((pid) => ({
            account_id: auth.accountId!,
            offer_id: inserted.id,
            publisher_id: pid,
            status: 'approved',
          })),
        );
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'offer.created',
        entityType: 'offer',
        entityId: inserted.id,
        after: inserted,
        ip: req.ip,
      });

      return reply.code(201).send({ offer: inserted });
    },
  );

  app.patch(
    '/offers/:id',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const parsed = offerInputSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid offer update', fields: parsed.error.flatten().fieldErrors },
        });
      }

      const { data: before } = await supabaseAdmin
        .from('offers')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!before) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      const d = parsed.data;
      const patch: Record<string, unknown> = {};
      if (d.name !== undefined) patch.name = d.name;
      if (d.status !== undefined) patch.status = d.status;
      if (d.networkId !== undefined) patch.network_id = d.networkId;
      if (d.domainId !== undefined) patch.domain_id = d.domainId;
      if (d.tags !== undefined) patch.tags = d.tags;
      if (d.vertical !== undefined) patch.vertical = d.vertical;
      if (d.countries !== undefined) patch.countries = d.countries;
      if (d.states !== undefined) patch.states = d.states;
      if (d.devices !== undefined) patch.devices = d.devices;
      if (d.defaultUrl !== undefined) patch.default_url = d.defaultUrl;
      if (d.deviceUrls !== undefined) patch.device_urls = d.deviceUrls;
      if (d.overridePerDevice !== undefined) patch.override_per_device = d.overridePerDevice;
      if (d.landingPages !== undefined) patch.landing_pages = d.landingPages;
      if (d.revenueMinor !== undefined) patch.revenue_minor = d.revenueMinor;
      if (d.payoutMinor !== undefined) patch.payout_minor = d.payoutMinor;
      if (d.perCountryPayouts !== undefined) patch.per_country_payouts = d.perCountryPayouts;
      if (d.currency !== undefined) patch.currency = d.currency;
      if (d.timezone !== undefined) patch.timezone = d.timezone;
      if (d.days !== undefined) patch.days = d.days;
      if (d.expiresAt !== undefined) patch.expires_at = d.expiresAt;
      if (d.filters !== undefined) patch.filters = d.filters;
      if (d.referrer !== undefined) patch.referrer = d.referrer;
      if (d.referralParams !== undefined) patch.referral_params = d.referralParams;
      if (d.caps !== undefined) patch.caps = d.caps;
      if (d.fallbackUrl !== undefined) patch.fallback_url = d.fallbackUrl;
      if (d.accessMode !== undefined) patch.access_mode = d.accessMode;
      if (d.description !== undefined) patch.description = d.description;

      const { data: updated, error } = await supabaseAdmin
        .from('offers')
        .update(patch)
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      if (d.publisherIds !== undefined) {
        await supabaseAdmin
          .from('offer_assignments')
          .delete()
          .eq('account_id', auth.accountId!)
          .eq('offer_id', id);
        if (d.publisherIds.length > 0) {
          await supabaseAdmin.from('offer_assignments').insert(
            d.publisherIds.map((pid) => ({
              account_id: auth.accountId!,
              offer_id: id,
              publisher_id: pid,
              status: 'approved',
            })),
          );
        }
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'offer.updated',
        entityType: 'offer',
        entityId: id,
        before,
        after: updated,
        ip: req.ip,
      });

      return { offer: updated };
    },
  );

  app.delete(
    '/offers/:id',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: deleted } = await supabaseAdmin
        .from('offers')
        .delete()
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!deleted) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'offer.deleted',
        entityType: 'offer',
        entityId: id,
        before: deleted,
        ip: req.ip,
      });
      return { ok: true };
    },
  );

  app.post(
    '/offers/:id/clone',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: src } = await supabaseAdmin
        .from('offers')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!src) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      const { count } = await supabaseAdmin
        .from('offers')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', auth.accountId!);
      const { id: _oldId, created_at: _c, updated_at: _u, ...rest } = src;

      const { data: cloned, error } = await supabaseAdmin
        .from('offers')
        .insert({
          ...rest,
          public_id: nanoid(12),
          display_code: `OFR-${1000 + (count ?? 0) + 1}`,
          name: `${src.name} (Copy)`,
          status: 'draft',
        })
        .select('*')
        .single();
      if (error) throw error;

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'offer.cloned',
        entityType: 'offer',
        entityId: cloned.id,
        after: cloned,
        ip: req.ip,
      });
      return reply.code(201).send({ offer: cloned });
    },
  );

  app.post(
    '/offers/:id/archive',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: updated } = await supabaseAdmin
        .from('offers')
        .update({ status: 'archived', archived_at: new Date().toISOString() })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!updated) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'offer.archived',
        entityType: 'offer',
        entityId: id,
        after: updated,
        ip: req.ip,
      });
      return { offer: updated };
    },
  );

  app.post(
    '/offers/bulk',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = offerBulkSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid bulk request' } });
      }

      const { ids, action } = parsed.data;
      if (action === 'delete') {
        await supabaseAdmin.from('offers').delete().eq('account_id', auth.accountId!).in('id', ids);
      } else {
        const nextStatus = action === 'enable' ? 'active' : action === 'pause' ? 'paused' : 'archived';
        const patch: Record<string, unknown> = { status: nextStatus };
        if (action === 'archive') patch.archived_at = new Date().toISOString();
        await supabaseAdmin.from('offers').update(patch).eq('account_id', auth.accountId!).in('id', ids);
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: `offer.bulk_${action}`,
        entityType: 'offer',
        entityId: ids.join(','),
        after: { ids, action },
        ip: req.ip,
      });

      return { ok: true, affected: ids.length };
    },
  );

  app.post(
    '/offers/import',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const body = req.body as { csvText?: string; dryRun?: boolean };
      if (!body.csvText) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'csvText is required' } });
      }

      const rawRows = parseCsvLines(body.csvText);
      const errors: Array<{ row: number; message: string }> = [];
      const validPayloads: Array<ReturnType<typeof offerInputSchema.parse>> = [];

      rawRows.forEach((raw, index) => {
        const candidate = {
          name: raw.name ?? '',
          defaultUrl: raw.defaultUrl ?? raw.default_url ?? '',
          vertical: raw.vertical || 'Insurance',
          countries: raw.countries ? raw.countries.split('|').filter(Boolean) : ['US'],
          revenueMinor: Number(raw.revenueMinor ?? raw.revenue_minor ?? 0),
          payoutMinor: Number(raw.payoutMinor ?? raw.payout_minor ?? 0),
          status: (raw.status as 'active' | 'paused' | 'draft') || 'active',
        };
        const parsed = offerInputSchema.safeParse(candidate);
        if (!parsed.success) {
          const msg = parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
          errors.push({ row: index + 2, message: msg });
        } else {
          validPayloads.push(parsed.data);
        }
      });

      const createdIds: string[] = [];
      if (!body.dryRun && validPayloads.length > 0) {
        const { count } = await supabaseAdmin
          .from('offers')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', auth.accountId!);
        let seq = 1000 + (count ?? 0) + 1;

        const rowsToInsert = validPayloads.map((p) => ({
          account_id: auth.accountId!,
          public_id: nanoid(12),
          display_code: `OFR-${seq++}`,
          ...mapOfferToDb(p),
        }));

        const { data: inserted, error } = await supabaseAdmin
          .from('offers')
          .insert(rowsToInsert)
          .select('id');
        if (error) throw error;
        for (const r of inserted ?? []) createdIds.push(r.id);

        await writeAuditLog({
          accountId: auth.accountId,
          actorId: auth.userId,
          actorRole: auth.role,
          action: 'offer.csv_imported',
          entityType: 'offer',
          entityId: createdIds.join(','),
          after: { createdCount: createdIds.length, errorCount: errors.length },
          ip: req.ip,
        });
      }

      return {
        totalRows: rawRows.length,
        validCount: validPayloads.length,
        errorCount: errors.length,
        errors,
        createdIds,
      };
    },
  );

  app.get(
    '/offers/:id/links',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const q = req.query as { publisherId?: string };

      const { data: offer } = await supabaseAdmin
        .from('offers')
        .select('id, public_id, domains(name)')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!offer) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      const domainObj = offer.domains as unknown as { name?: string } | null;
      const host = domainObj?.name ?? 'track.localhost';
      let pubPublicId = '{publisher_id}';
      if (q.publisherId) {
        const { data: pub } = await supabaseAdmin
          .from('publishers')
          .select('public_id')
          .eq('account_id', auth.accountId!)
          .eq('id', q.publisherId)
          .maybeSingle();
        if (pub) pubPublicId = pub.public_id;
      }

      return {
        trackingUrl: `https://${host}/go-go?o=${offer.public_id}&p=${pubPublicId}`,
        postbackUrl: `https://${host}/postback?c={aff_click_id}`,
      };
    },
  );

  app.post(
    '/offers/:id/test-click',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: offer } = await supabaseAdmin
        .from('offers')
        .select('id, default_url, override_per_device, device_urls, referrer')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!offer) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Offer not found' } });

      const urls = (offer.device_urls ?? {}) as Record<string, string | undefined>;
      const pick = (dev: string) =>
        offer.override_per_device && urls[dev] ? urls[dev]! : offer.default_url;

      return {
        offerId: offer.id,
        referrer: offer.referrer,
        destinations: {
          pc: pick('pc'),
          android: pick('android'),
          ios: pick('ios'),
          tablet: pick('tablet'),
        },
      };
    },
  );

  app.get(
    '/offers/:id/requests',
    { preHandler: [requireAuth, requirePermission('offers:read')] },
    async (req) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data } = await supabaseAdmin
        .from('offer_assignments')
        .select('publisher_id, status, created_at, publishers(display_code, name, email)')
        .eq('account_id', auth.accountId!)
        .eq('offer_id', id)
        .eq('status', 'requested');
      return { data: data ?? [] };
    },
  );

  app.post(
    '/offers/:id/requests/:publisherId/:action',
    { preHandler: [requireAuth, requirePermission('offers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id, publisherId, action } = req.params as {
        id: string;
        publisherId: string;
        action: string;
      };
      if (action !== 'approve' && action !== 'reject') {
        return reply.code(400).send({ error: { code: 'INVALID_ACTION', message: 'Action must be approve or reject' } });
      }
      const nextStatus = action === 'approve' ? 'approved' : 'rejected';
      await supabaseAdmin
        .from('offer_assignments')
        .update({ status: nextStatus })
        .eq('account_id', auth.accountId!)
        .eq('offer_id', id)
        .eq('publisher_id', publisherId);
      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: `offer.access_${nextStatus}`,
        entityType: 'offer',
        entityId: id,
        after: { publisherId, status: nextStatus },
        ip: req.ip,
      });
      return { ok: true, status: nextStatus };
    },
  );
}
