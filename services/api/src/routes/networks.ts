import type { FastifyInstance } from 'fastify';
import { networkInputSchema } from '@brand-analytics/shared';
import { writeAuditLog } from '../db/scoped.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { statsService } from '../services/stats.js';

function computePostbackHealth(lastConversionAt: string | null, offerCount: number): 'green' | 'amber' | 'red' {
  if (offerCount === 0) return 'green';
  if (!lastConversionAt) return 'amber';
  const ageMs = Date.now() - new Date(lastConversionAt).getTime();
  if (ageMs <= 24 * 60 * 60 * 1000) return 'green';
  if (ageMs <= 72 * 60 * 60 * 1000) return 'amber';
  return 'red';
}

export async function networkRoutes(app: FastifyInstance) {
  app.get(
    '/postback-templates',
    { preHandler: [requireAuth, requirePermission('networks:read')] },
    async () => {
      const { data, error } = await supabaseAdmin
        .from('postback_templates')
        .select('*')
        .order('software_type', { ascending: true });
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.get(
    '/networks',
    { preHandler: [requireAuth, requirePermission('networks:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }
      const q = req.query as { page?: string; pageSize?: string; q?: string; status?: string };
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));

      let query = supabaseAdmin
        .from('networks')
        .select('*', { count: 'exact' })
        .eq('account_id', auth.accountId)
        .order('created_at', { ascending: false });

      if (q.status) query = query.eq('status', q.status);
      if (q.q) query = query.or(`name.ilike.%${q.q}%,display_code.ilike.%${q.q}%,software_type.ilike.%${q.q}%`);

      const from = (page - 1) * pageSize;
      const { data, error, count } = await query.range(from, from + pageSize - 1);
      if (error) throw error;

      const rows = data ?? [];
      const ids = rows.map((r) => r.id);
      const convCounts = await statsService.getNetworkConversionCounts(auth.accountId, ids);

      const { data: offerCounts } = ids.length
        ? await supabaseAdmin
            .from('offers')
            .select('network_id')
            .eq('account_id', auth.accountId)
            .in('network_id', ids)
        : { data: [] };

      const offersByNetwork: Record<string, number> = {};
      for (const o of offerCounts ?? []) {
        if (o.network_id) offersByNetwork[o.network_id] = (offersByNetwork[o.network_id] ?? 0) + 1;
      }

      return {
        data: rows.map((r) => ({
          ...r,
          conversionCount: convCounts[r.id] ?? 0,
          offerCount: offersByNetwork[r.id] ?? 0,
          postbackHealth: computePostbackHealth(r.last_conversion_at, offersByNetwork[r.id] ?? 0),
        })),
        page,
        pageSize,
        total: count ?? 0,
      };
    },
  );

  app.post(
    '/networks',
    { preHandler: [requireAuth, requirePermission('networks:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }
      const parsed = networkInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid network payload', fields: parsed.error.flatten().fieldErrors },
        });
      }

      const { count } = await supabaseAdmin
        .from('networks')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', auth.accountId);
      const displayCode = `NET-${100 + (count ?? 0) + 1}`;

      const { data: tpl } = await supabaseAdmin
        .from('postback_templates')
        .select('id')
        .eq('software_type', parsed.data.softwareType)
        .maybeSingle();

      const { data: inserted, error } = await supabaseAdmin
        .from('networks')
        .insert({
          account_id: auth.accountId,
          display_code: displayCode,
          name: parsed.data.name,
          software_type: parsed.data.softwareType,
          custom_tracking_param: parsed.data.customTrackingParam || null,
          custom_postback_url: parsed.data.customPostbackUrl || null,
          allow_duplicate_conversions: parsed.data.allowDuplicateConversions,
          payout_type: parsed.data.payoutType,
          default_currency: parsed.data.defaultCurrency,
          hold_days: parsed.data.holdDays,
          status: parsed.data.status,
          postback_template_id: tpl?.id ?? null,
        })
        .select('*')
        .single();

      if (error || !inserted) {
        return reply.code(400).send({ error: { code: 'CREATE_FAILED', message: error?.message ?? 'Failed to create network' } });
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'network.created',
        entityType: 'network',
        entityId: inserted.id,
        after: inserted,
        ip: req.ip,
      });

      return reply.code(201).send({ network: inserted });
    },
  );

  app.patch(
    '/networks/:id',
    { preHandler: [requireAuth, requirePermission('networks:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const parsed = networkInputSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid network update' } });
      }

      const { data: before } = await supabaseAdmin
        .from('networks')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!before) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Network not found' } });

      const patch: Record<string, unknown> = {};
      if (parsed.data.name !== undefined) patch.name = parsed.data.name;
      if (parsed.data.softwareType !== undefined) {
        patch.software_type = parsed.data.softwareType;
        const { data: tpl } = await supabaseAdmin
          .from('postback_templates')
          .select('id')
          .eq('software_type', parsed.data.softwareType)
          .maybeSingle();
        patch.postback_template_id = tpl?.id ?? null;
      }
      if (parsed.data.customTrackingParam !== undefined) {
        patch.custom_tracking_param = parsed.data.customTrackingParam || null;
      }
      if (parsed.data.customPostbackUrl !== undefined) {
        patch.custom_postback_url = parsed.data.customPostbackUrl || null;
      }
      if (parsed.data.allowDuplicateConversions !== undefined)
        patch.allow_duplicate_conversions = parsed.data.allowDuplicateConversions;
      if (parsed.data.payoutType !== undefined) patch.payout_type = parsed.data.payoutType;
      if (parsed.data.defaultCurrency !== undefined) patch.default_currency = parsed.data.defaultCurrency;
      if (parsed.data.holdDays !== undefined) patch.hold_days = parsed.data.holdDays;
      if (parsed.data.status !== undefined) patch.status = parsed.data.status;

      const { data: updated, error } = await supabaseAdmin
        .from('networks')
        .update(patch)
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'network.updated',
        entityType: 'network',
        entityId: id,
        before,
        after: updated,
        ip: req.ip,
      });

      return { network: updated };
    },
  );

  app.delete(
    '/networks/:id',
    { preHandler: [requireAuth, requirePermission('networks:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: deleted } = await supabaseAdmin
        .from('networks')
        .delete()
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!deleted) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Network not found' } });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'network.deleted',
        entityType: 'network',
        entityId: id,
        before: deleted,
        ip: req.ip,
      });
      return { ok: true };
    },
  );

  app.get(
    '/networks/:id/postback-template',
    { preHandler: [requireAuth, requirePermission('networks:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: net } = await supabaseAdmin
        .from('networks')
        .select('id, software_type, postback_template_id, custom_tracking_param, custom_postback_url')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!net) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Network not found' } });

      const { data: tpl } = await supabaseAdmin
        .from('postback_templates')
        .select('*')
        .eq('software_type', net.software_type)
        .maybeSingle();

      return {
        template: tpl
          ? {
              ...tpl,
              url_pattern: net.custom_postback_url || tpl.url_pattern,
            }
          : null,
        customTrackingParam: net.custom_tracking_param ?? null,
        customPostbackUrl: net.custom_postback_url ?? null,
      };
    },
  );

  app.post(
    '/networks/:id/test-postback',
    { preHandler: [requireAuth, requirePermission('networks:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: net } = await supabaseAdmin
        .from('networks')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!net) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Network not found' } });

      const { data: tpl } = await supabaseAdmin
        .from('postback_templates')
        .select('url_pattern')
        .eq('software_type', net.software_type)
        .maybeSingle();

      return {
        ok: true,
        networkId: net.id,
        softwareType: net.software_type,
        sampleUrl:
          net.custom_postback_url ||
          tpl?.url_pattern ||
          'https://{domain}/postback?c={aff_click_id}&payout={payout}',
        checkedAt: new Date().toISOString(),
      };
    },
  );
}
