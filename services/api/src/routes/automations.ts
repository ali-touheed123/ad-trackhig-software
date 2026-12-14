import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeAuditLog } from '../db/scoped.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const ruleSchema = z.object({
  name: z.string().min(2).max(120),
  triggerType: z.enum([
    'offer_expiring',
    'cap_reached',
    'clicks_no_conversions',
    'proxy_traffic',
    'unchecked_conversion',
  ]),
  triggerParams: z.record(z.unknown()).default({}),
  actionType: z.enum(['alert', 'pause_offer', 'use_fallback', 'block_click', 'auto_approve']),
  actionParams: z.record(z.unknown()).default({}),
  requireConfirm: z.boolean().default(false),
  status: z.enum(['active', 'paused']).default('active'),
});

export async function automationRoutes(app: FastifyInstance) {
  app.get(
    '/automations',
    { preHandler: [requireAuth, requirePermission('automations:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data, error } = await supabaseAdmin
        .from('automation_rules')
        .select('*')
        .eq('account_id', auth.accountId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.post(
    '/automations',
    { preHandler: [requireAuth, requirePermission('automations:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = ruleSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid automation rule' } });
      }
      const { data, error } = await supabaseAdmin
        .from('automation_rules')
        .insert({
          account_id: auth.accountId!,
          name: parsed.data.name,
          trigger_type: parsed.data.triggerType,
          trigger_params: parsed.data.triggerParams,
          action_type: parsed.data.actionType,
          action_params: parsed.data.actionParams,
          require_confirm: parsed.data.requireConfirm,
          status: parsed.data.status,
        })
        .select('*')
        .single();
      if (error) throw error;

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'automation.created',
        entityType: 'automation_rule',
        entityId: data.id,
        after: data,
        ip: req.ip,
      });

      return reply.code(201).send({ rule: data });
    },
  );

  app.patch(
    '/automations/:id',
    { preHandler: [requireAuth, requirePermission('automations:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = req.body as { status?: 'active' | 'paused'; requireConfirm?: boolean };
      const patch: Record<string, unknown> = {};
      if (body.status) patch.status = body.status;
      if (body.requireConfirm !== undefined) patch.require_confirm = body.requireConfirm;

      const { data } = await supabaseAdmin
        .from('automation_rules')
        .update(patch)
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!data) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Rule not found' } });
      return { rule: data };
    },
  );

  app.delete(
    '/automations/:id',
    { preHandler: [requireAuth, requirePermission('automations:write')] },
    async (req) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      await supabaseAdmin.from('automation_rules').delete().eq('account_id', auth.accountId!).eq('id', id);
      return { ok: true };
    },
  );

  app.get(
    '/automations/runs',
    { preHandler: [requireAuth, requirePermission('automations:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data, error } = await supabaseAdmin
        .from('automation_runs')
        .select('*, automation_rules(name, trigger_type, action_type)')
        .eq('account_id', auth.accountId!)
        .order('at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.post(
    '/automations/runs/:id/confirm',
    { preHandler: [requireAuth, requirePermission('automations:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: run } = await supabaseAdmin
        .from('automation_runs')
        .select('*, automation_rules(action_type)')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .eq('status', 'pending_confirm')
        .maybeSingle();

      if (!run) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Pending run not found' } });
      const actionType = (run.automation_rules as { action_type?: string } | null)?.action_type;

      if (actionType === 'pause_offer' && run.affected_ids.length > 0) {
        await supabaseAdmin
          .from('offers')
          .update({ status: 'paused' })
          .eq('account_id', auth.accountId!)
          .in('id', run.affected_ids);
      } else if (actionType === 'block_click' && run.affected_ids.length > 0) {
        await supabaseAdmin.from('ip_blocklist').upsert(
          run.affected_ids.map((ip: string) => ({
            account_id: auth.accountId!,
            ip_or_cidr: ip,
            reason: 'Confirmed automation block',
          })),
          { onConflict: 'account_id,ip_or_cidr' },
        );
      }

      const { data: updated } = await supabaseAdmin
        .from('automation_runs')
        .update({ status: 'confirmed' })
        .eq('id', id)
        .select('*')
        .single();

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'automation.run_confirmed',
        entityType: 'automation_run',
        entityId: id,
        after: updated,
        ip: req.ip,
      });

      return { run: updated };
    },
  );

  app.post(
    '/automations/runs/:id/dismiss',
    { preHandler: [requireAuth, requirePermission('automations:write')] },
    async (req) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data } = await supabaseAdmin
        .from('automation_runs')
        .update({ status: 'dismissed' })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      return { run: data };
    },
  );
}
