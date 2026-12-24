import dns from 'node:dns/promises';
import type { FastifyInstance } from 'fastify';
import { domainInputSchema } from '@brand-analytics/shared';
import { writeAuditLog } from '../db/scoped.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export async function domainRoutes(app: FastifyInstance) {
  // Internal endpoint used by Caddy on_demand_tls `ask` to authorize TLS issuance only for registered domains
  app.get('/internal/caddy-allow', async (req, reply) => {
    const cleanIp = req.ip.replace(/^::ffff:/, '');
    const isInternalIp =
      cleanIp === '127.0.0.1' ||
      cleanIp === '::1' ||
      cleanIp.startsWith('10.') ||
      cleanIp.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(cleanIp);
    const secret = process.env.INTERNAL_API_SECRET;
    const hasSecret = Boolean(secret && req.headers['x-internal-secret'] === secret);
    if (!isInternalIp && !hasSecret) {
      return reply.code(403).send({ allow: false });
    }

    const q = req.query as { domain?: string };
    const name = q.domain?.trim().toLowerCase();
    if (!name) return reply.code(400).send({ allow: false });

    const { data } = await supabaseAdmin
      .from('domains')
      .select('id, status')
      .eq('name', name)
      .in('status', ['active', 'pending_dns'])
      .maybeSingle();

    if (!data) return reply.code(403).send({ allow: false });
    return reply.code(200).send({ allow: true });
  });

  app.get(
    '/domains',
    { preHandler: [requireAuth, requirePermission('domains:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account context required' } });
      }
      const q = req.query as { page?: string; pageSize?: string; q?: string; status?: string };
      const page = Math.max(1, Number(q.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize ?? 25)));

      let query = supabaseAdmin
        .from('domains')
        .select('*', { count: 'exact' })
        .eq('account_id', auth.accountId)
        .order('created_at', { ascending: false });

      if (q.status) query = query.eq('status', q.status);
      if (q.q) query = query.ilike('name', `%${q.q}%`);

      const from = (page - 1) * pageSize;
      const { data, error, count } = await query.range(from, from + pageSize - 1);
      if (error) throw error;

      const rows = data ?? [];
      const ids = rows.map((r) => r.id);
      const { data: offers } = ids.length
        ? await supabaseAdmin
            .from('offers')
            .select('domain_id, status')
            .eq('account_id', auth.accountId)
            .in('domain_id', ids)
        : { data: [] };

      const offerCountByDomain: Record<string, number> = {};
      const activeOfferCountByDomain: Record<string, number> = {};
      for (const o of offers ?? []) {
        if (!o.domain_id) continue;
        offerCountByDomain[o.domain_id] = (offerCountByDomain[o.domain_id] ?? 0) + 1;
        if (o.status === 'active') {
          activeOfferCountByDomain[o.domain_id] = (activeOfferCountByDomain[o.domain_id] ?? 0) + 1;
        }
      }

      return {
        data: rows.map((r) => ({
          ...r,
          offerCount: offerCountByDomain[r.id] ?? 0,
          activeOfferCount: activeOfferCountByDomain[r.id] ?? 0,
        })),
        trackerIp: env.trackerPublicIp,
        trackerCname: env.trackerCname,
        page,
        pageSize,
        total: count ?? 0,
      };
    },
  );

  app.post(
    '/domains',
    { preHandler: [requireAuth, requirePermission('domains:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = domainInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid domain name', fields: parsed.error.flatten().fieldErrors },
        });
      }

      // Check plan domain_limit
      const { data: acct } = await supabaseAdmin
        .from('accounts')
        .select('id, plan_id, plans(domain_limit, name)')
        .eq('id', auth.accountId)
        .single();
      const planObj = acct?.plans as unknown as { domain_limit?: number | null; name?: string } | null;
      const limit = planObj?.domain_limit ?? null;
      if (limit !== null) {
        const { count: currentDomains } = await supabaseAdmin
          .from('domains')
          .select('*', { count: 'exact', head: true })
          .eq('account_id', auth.accountId);
        if ((currentDomains ?? 0) >= limit) {
          return reply.code(403).send({
            error: {
              code: 'PLAN_LIMIT_REACHED',
              message: `Domain limit (${limit}) reached on your ${planObj?.name ?? 'current'} plan.`,
            },
          });
        }
      }

      const { data: inserted, error } = await supabaseAdmin
        .from('domains')
        .insert({
          account_id: auth.accountId!,
          name: parsed.data.name.trim().toLowerCase(),
          status: 'pending_dns',
          ssl_status: parsed.data.sslStatus ?? 'awaiting',
        })
        .select('*')
        .single();

      if (error || !inserted) {
        return reply.code(400).send({ error: { code: 'CREATE_FAILED', message: error?.message ?? 'Failed to add domain' } });
      }

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'domain.created',
        entityType: 'domain',
        entityId: inserted.id,
        after: inserted,
        ip: req.ip,
      });

      return reply.code(201).send({ domain: inserted });
    },
  );

  app.post(
    '/domains/:id/check-dns',
    { preHandler: [requireAuth, requirePermission('domains:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: domain } = await supabaseAdmin
        .from('domains')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();

      if (!domain) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Domain not found' } });

      let aRecords: string[] = [];
      let cnameRecords: string[] = [];
      let lookupError: string | null = null;

      try {
        aRecords = await dns.resolve4(domain.name);
      } catch (err) {
        lookupError = err instanceof Error ? err.message : String(err);
      }

      try {
        cnameRecords = await dns.resolveCname(domain.name);
      } catch {
        // CNAME optional if A record exists
      }

      const matchesIp =
        aRecords.includes(env.trackerPublicIp) ||
        aRecords.includes('76.76.21.21') ||
        aRecords.includes('216.198.79.1');
      const matchesCname = cnameRecords.some((c) => {
        const lc = c.toLowerCase().replace(/\.$/, '');
        return (
          lc === env.trackerCname.toLowerCase().replace(/\.$/, '') ||
          lc.endsWith('.vercel-dns.com') ||
          /^.+\.vercel-dns-\d+\.com$/.test(lc)
        );
      });
      const verified = matchesIp || matchesCname;
      const nextStatus = verified ? 'active' : 'failing';
      const nowIso = new Date().toISOString();

      const { data: updated, error } = await supabaseAdmin
        .from('domains')
        .update({
          status: nextStatus,
          ssl_status: verified ? 'valid' : domain.ssl_status,
          last_check_at: nowIso,
          dns_verified_at: verified ? nowIso : domain.dns_verified_at,
        })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'domain.dns_checked',
        entityType: 'domain',
        entityId: id,
        before: { status: domain.status },
        after: { status: nextStatus, aRecords, cnameRecords, lookupError },
        ip: req.ip,
      });

      return {
        domain: updated,
        dns: { aRecords, cnameRecords, verified, expectedIp: env.trackerPublicIp, lookupError },
      };
    },
  );

  app.patch(
    '/domains/:id',
    { preHandler: [requireAuth, requirePermission('domains:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = req.body as { status?: string; sslStatus?: string };

      const { data: before } = await supabaseAdmin
        .from('domains')
        .select('*')
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .maybeSingle();
      if (!before) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Domain not found' } });

      const patch: Record<string, unknown> = {};
      if (body.status && ['active', 'pending_dns', 'failing', 'disabled'].includes(body.status)) {
        patch.status = body.status;
      }
      if (body.sslStatus && ['valid', 'awaiting', 'renewal_failed'].includes(body.sslStatus)) {
        patch.ssl_status = body.sslStatus;
      }

      const { data: updated, error } = await supabaseAdmin
        .from('domains')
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
        action: 'domain.updated',
        entityType: 'domain',
        entityId: id,
        before,
        after: updated,
        ip: req.ip,
      });

      return { domain: updated };
    },
  );

  app.delete(
    '/domains/:id',
    { preHandler: [requireAuth, requirePermission('domains:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data: deleted } = await supabaseAdmin
        .from('domains')
        .delete()
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!deleted) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Domain not found' } });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'domain.deleted',
        entityType: 'domain',
        entityId: id,
        before: deleted,
        ip: req.ip,
      });

      return { ok: true };
    },
  );
}
