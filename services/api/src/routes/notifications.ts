import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { enqueueMailOutbox, writeAuditLog } from '../db/scoped.js';
import { decryptSecret } from '../lib/crypto.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export interface NotificationDeliveryProvider {
  send(opts: { accountId: string; recipients: Array<{ id: string; email: string }>; heading: string; body: string }): Promise<number>;
}

const createNotifSchema = z.object({
  heading: z.string().min(2).max(160),
  body: z.string().min(2).max(2000),
  template: z.string().default('blank'),
  audience: z.object({
    type: z.enum(['all', 'tier', 'inactive_days', 'selected']),
    tier: z.string().optional(),
    inactiveDays: z.number().int().min(1).optional(),
    ids: z.array(z.string().uuid()).optional(),
  }),
  channels: z.array(z.enum(['in_app', 'email', 'telegram'])).min(1),
  scheduledAt: z.string().nullable().optional(),
});

export async function notificationRoutes(app: FastifyInstance) {
  app.get(
    '/notifications',
    { preHandler: [requireAuth, requirePermission('notifications:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data: notifs, error } = await supabaseAdmin
        .from('notifications')
        .select('*')
        .eq('account_id', auth.accountId!)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;

      const ids = (notifs ?? []).map((n) => n.id);
      const { data: receipts } = ids.length
        ? await supabaseAdmin
            .from('notification_receipts')
            .select('notification_id')
            .in('notification_id', ids)
        : { data: [] };

      const readCounts: Record<string, number> = {};
      for (const r of receipts ?? []) {
        readCounts[r.notification_id] = (readCounts[r.notification_id] ?? 0) + 1;
      }

      return {
        data: (notifs ?? []).map((n) => ({
          ...n,
          reads: readCounts[n.id] ?? 0,
        })),
      };
    },
  );

  app.post(
    '/notifications',
    { preHandler: [requireAuth, requirePermission('notifications:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = createNotifSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid notification payload' } });
      }

      // Resolve audience publishers
      let pubQuery = supabaseAdmin
        .from('publishers')
        .select('id, email, tier, last_active_at')
        .eq('account_id', auth.accountId!)
        .eq('status', 'active');

      if (parsed.data.audience.type === 'tier' && parsed.data.audience.tier) {
        pubQuery = pubQuery.eq('tier', parsed.data.audience.tier);
      } else if (parsed.data.audience.type === 'selected' && parsed.data.audience.ids?.length) {
        pubQuery = pubQuery.in('id', parsed.data.audience.ids);
      }

      const { data: pubs } = await pubQuery;
      let recipients = pubs ?? [];
      if (parsed.data.audience.type === 'inactive_days') {
        const days = parsed.data.audience.inactiveDays ?? 14;
        const cutoff = Date.now() - days * 86400_000;
        recipients = recipients.filter(
          (p) => !p.last_active_at || new Date(p.last_active_at).getTime() < cutoff,
        );
      }

      let deliveries = 0;
      const isImmediate = !parsed.data.scheduledAt;

      if (isImmediate) {
        if (parsed.data.channels.includes('in_app')) {
          deliveries = recipients.length;
        }
        if (parsed.data.channels.includes('email')) {
          for (const r of recipients) {
            await enqueueMailOutbox({
              accountId: auth.accountId!,
              toEmail: r.email,
              subject: parsed.data.heading,
              body: parsed.data.body,
              meta: { type: 'operator_notification' },
            });
          }
          deliveries = Math.max(deliveries, recipients.length);
        }
        if (parsed.data.channels.includes('telegram')) {
          const { data: intg } = await supabaseAdmin
            .from('integration_settings')
            .select('telegram_bot_token_enc, telegram_chat_id')
            .eq('account_id', auth.accountId!)
            .maybeSingle();
          if (intg?.telegram_bot_token_enc && intg?.telegram_chat_id) {
            const token = decryptSecret(intg.telegram_bot_token_enc);
            if (token) {
              await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  chat_id: intg.telegram_chat_id,
                  text: `*${parsed.data.heading}*\n${parsed.data.body}`,
                  parse_mode: 'Markdown',
                }),
                signal: AbortSignal.timeout(3000),
              }).catch(() => undefined);
            }
          }
        }
      }

      const { data: notif, error } = await supabaseAdmin
        .from('notifications')
        .insert({
          account_id: auth.accountId!,
          heading: parsed.data.heading,
          body: parsed.data.body,
          audience: parsed.data.audience,
          channels: parsed.data.channels,
          template: parsed.data.template,
          scheduled_at: parsed.data.scheduledAt ?? null,
          sent_at: isImmediate ? new Date().toISOString() : null,
          deliveries,
        })
        .select('*')
        .single();
      if (error) throw error;

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'notification.created',
        entityType: 'notification',
        entityId: notif.id,
        after: { heading: notif.heading, deliveries },
        ip: req.ip,
      });

      return reply.code(201).send({ notification: notif });
    },
  );
}
