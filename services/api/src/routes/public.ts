import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';

const applicationSchema = z.object({
  name: z.string().min(2).max(120),
  company: z.string().min(2).max(120),
  email: z.string().email(),
  website: z.string().url().optional().or(z.literal('')),
  trafficSources: z.array(z.string()).min(1),
  estimatedMonthlyClicks: z.string().min(1).max(80),
  accountCode: z.string().optional(),
  website_hp: z.string().optional(), // honeypot
});

export async function publicRoutes(app: FastifyInstance) {
  app.post(
    '/public/applications',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const parsed = applicationSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Please check your application fields',
            fields: parsed.error.flatten().fieldErrors,
          },
        });
      }

      // Honeypot trap: return plausible 201 without creating any database record
      if (parsed.data.website_hp && parsed.data.website_hp.trim().length > 0) {
        return reply.code(201).send({
          applicationCode: `APP-${new Date().getUTCFullYear()}-${crypto.randomInt(1000, 9999)}`,
          status: 'pending',
        });
      }

      let accountQuery = supabaseAdmin
        .from('accounts')
        .select('id')
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1);

      if (parsed.data.accountCode) {
        accountQuery = supabaseAdmin
          .from('accounts')
          .select('id')
          .eq('display_code', parsed.data.accountCode)
          .limit(1);
      }

      const { data: accounts } = await accountQuery;
      const targetAccount = accounts?.[0];
      if (!targetAccount) {
        return reply.code(404).send({
          error: { code: 'ACCOUNT_NOT_FOUND', message: 'Target workspace not found' },
        });
      }

      const applicationCode = `APP-${new Date().getUTCFullYear()}-${crypto.randomInt(1000, 9999)}`;
      const { data: inserted, error } = await supabaseAdmin
        .from('publisher_applications')
        .insert({
          account_id: targetAccount.id,
          application_code: applicationCode,
          name: parsed.data.name.trim(),
          company: parsed.data.company.trim(),
          email: parsed.data.email.trim().toLowerCase(),
          website: parsed.data.website ?? '',
          traffic_sources: parsed.data.trafficSources,
          estimated_monthly_clicks: parsed.data.estimatedMonthlyClicks,
          status: 'pending',
        })
        .select('id, application_code, status, created_at')
        .single();

      if (error || !inserted) {
        return reply.code(500).send({
          error: { code: 'APPLICATION_FAILED', message: error?.message ?? 'Unable to submit' },
        });
      }

      return reply.code(201).send({
        id: inserted.id,
        applicationCode: inserted.application_code,
        status: inserted.status,
      });
    },
  );
}
