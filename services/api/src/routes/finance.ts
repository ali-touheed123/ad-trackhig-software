import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pgPool } from '../lib/clients.js';
import { decryptSecret, maskTail } from '../lib/crypto.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const adjustmentSchema = z.object({
  publisherId: z.string().uuid(),
  amountMinor: z.number().int().refine((v) => v !== 0, 'Amount must be non-zero'),
  reason: z.string().min(3).max(300),
});

const batchSchema = z.object({
  publisherIds: z.array(z.string().uuid()).min(1),
  preview: z.boolean().default(false),
});

const invoiceSchema = z.object({
  networkId: z.string().uuid().nullable().optional(),
  period: z.string().min(2).max(60),
  amountMinor: z.number().int().min(1),
  dueAt: z.string().optional(),
});

function formatMaskedMethod(pm: Record<string, unknown> | null): string {
  if (!pm || !pm.type) return 'Not configured';
  const type = String(pm.type).toUpperCase();
  const masked = pm.masked ? String(pm.masked) : '';
  return masked ? `${type} (${masked})` : type;
}

export async function financeRoutes(app: FastifyInstance) {
  app.get(
    '/finance/summary',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });

      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const prevMonthStart = new Date(monthStart);
      prevMonthStart.setUTCMonth(prevMonthStart.getUTCMonth() - 1);

      const [owedRes, paidCurrRes, paidPrevRes, recvRes] = await Promise.all([
        pgPool.query(
          `select coalesce(sum(amount_minor), 0)::int as total_owed
           from public.ledger_entries where account_id = $1`,
          [auth.accountId],
        ),
        pgPool.query(
          `select coalesce(sum(abs(amount_minor)), 0)::int as paid
           from public.ledger_entries where account_id = $1 and type = 'payout' and at >= $2`,
          [auth.accountId, monthStart.toISOString()],
        ),
        pgPool.query(
          `select coalesce(sum(abs(amount_minor)), 0)::int as paid
           from public.ledger_entries where account_id = $1 and type = 'payout' and at >= $2 and at < $3`,
          [auth.accountId, prevMonthStart.toISOString(), monthStart.toISOString()],
        ),
        pgPool.query(
          `select coalesce(sum(amount_minor), 0)::int as received
           from public.payments where account_id = $1 and direction = 'received' and at >= $2`,
          [auth.accountId, monthStart.toISOString()],
        ),
      ]);

      const paidThisMonth = Number(paidCurrRes.rows[0]?.paid ?? 0);
      const paidLastMonth = Number(paidPrevRes.rows[0]?.paid ?? 0);
      const paidDeltaPct =
        paidLastMonth > 0
          ? Math.round(((paidThisMonth - paidLastMonth) / paidLastMonth) * 1000) / 10
          : paidThisMonth > 0
            ? 100
            : 0;

      return {
        totalOwedMinor: Number(owedRes.rows[0]?.total_owed ?? 0),
        paidThisMonthMinor: paidThisMonth,
        paidDeltaPct,
        receivedThisMonthMinor: Number(recvRes.rows[0]?.received ?? 0),
        currency: 'USD',
      };
    },
  );

  app.get(
    '/finance/balances',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req) => {
      const auth = req.auth!;
      const res = await pgPool.query(
        `select p.id, p.display_code, p.name, p.email, p.payout_method, p.min_payout_minor, p.payout_cycle,
                coalesce((select sum(l.amount_minor) from public.ledger_entries l where l.publisher_id = p.id), 0)::int as available_minor,
                coalesce((select sum(c.payout_minor) from public.conversions c where c.publisher_id = p.id and c.status = 'pending'), 0)::int as pending_minor
         from public.publishers p
         where p.account_id = $1 and p.type = 'publisher'
         order by available_minor desc`,
        [auth.accountId],
      );

      return {
        data: res.rows.map((r) => ({
          id: r.id,
          displayCode: r.display_code,
          name: r.name,
          email: r.email,
          methodLabel: formatMaskedMethod(r.payout_method),
          cycle: r.payout_cycle,
          minPayoutMinor: Number(r.min_payout_minor ?? 10000),
          availableMinor: Number(r.available_minor ?? 0),
          pendingMinor: Number(r.pending_minor ?? 0),
        })),
      };
    },
  );

  app.get(
    '/finance/payout-requests',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data, error } = await supabaseAdmin
        .from('payout_requests')
        .select('*, publishers(display_code, name)')
        .eq('account_id', auth.accountId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.post(
    '/finance/payout-requests/:id/approve',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as {
        tid?: string;
        senderBankName?: string;
        receiverBankName?: string;
        senderAccountNo?: string;
        receiverAccountNo?: string;
        markPaid?: boolean;
      };
      const patch: Record<string, unknown> = {
        status: body.markPaid ? 'paid' : 'approved',
      };
      if (body.tid !== undefined) {
        patch.tid = body.tid.trim();
        patch.reference = body.tid.trim();
      }
      if (body.senderBankName !== undefined) patch.sender_bank_name = body.senderBankName.trim();
      if (body.receiverBankName !== undefined) patch.receiver_bank_name = body.receiverBankName.trim();
      if (body.senderAccountNo !== undefined) patch.sender_account_no = body.senderAccountNo.trim();
      if (body.receiverAccountNo !== undefined) patch.receiver_account_no = body.receiverAccountNo.trim();

      const { data, error } = await supabaseAdmin
        .from('payout_requests')
        .update(patch)
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .in('status', ['requested', 'approved'])
        .select('*')
        .maybeSingle();
      if (error || !data) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Pending request not found' } });
      return { request: data };
    },
  );

  app.post(
    '/finance/payout-requests/:id/reject',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = req.body as { reason?: string };
      const { data, error } = await supabaseAdmin
        .from('payout_requests')
        .update({ status: 'rejected', reason: body.reason ?? 'Rejected by finance' })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .eq('status', 'requested')
        .select('*')
        .maybeSingle();
      if (error || !data) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Pending request not found' } });
      return { request: data };
    },
  );

  app.post(
    '/finance/payout-batches',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = batchSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Select at least one publisher' } });
      }

      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const items: Array<{
          publisherId: string;
          displayCode: string;
          name: string;
          amountMinor: number;
          method: string;
          destination: string;
        }> = [];

        // Lock selected publisher rows FOR UPDATE so concurrent approvals/payouts cannot overspend
        const pubRows = await client.query(
          `select id, display_code, name, payout_method, min_payout_minor
           from public.publishers
           where account_id = $1 and id = any($2::uuid[])
           for update`,
          [auth.accountId, parsed.data.publisherIds],
        );

        for (const p of pubRows.rows) {
          const balRes = await client.query(
            `select coalesce(sum(amount_minor), 0)::int as bal from public.ledger_entries where publisher_id = $1`,
            [p.id],
          );
          const bal = Number(balRes.rows[0]?.bal ?? 0);
          if (bal < Number(p.min_payout_minor ?? 10000) || bal <= 0) continue;

          const pm = (p.payout_method ?? {}) as Record<string, unknown>;
          const method = String(pm.type ?? 'ach');
          let dest = String(pm.masked ?? '');
          if (!parsed.data.preview && pm.encrypted) {
            const dec = decryptSecret(String(pm.encrypted));
            try {
              const obj = JSON.parse(dec) as { destination?: string };
              if (obj.destination) dest = maskTail(obj.destination);
            } catch {
              dest = dec ? maskTail(dec) : dest;
            }
          }

          items.push({
            publisherId: p.id,
            displayCode: p.display_code,
            name: p.name,
            amountMinor: bal,
            method,
            destination: dest,
          });
        }

        const totalMinor = items.reduce((s, i) => s + i.amountMinor, 0);

        if (parsed.data.preview) {
          await client.query('ROLLBACK');
          return { preview: true, items, totalMinor };
        }

        if (items.length === 0) {
          await client.query('ROLLBACK');
          return reply.code(400).send({
            error: { code: 'NO_ELIGIBLE_PUBLISHERS', message: 'No selected publishers meet minimum balance' },
          });
        }

        const csvLines = ['publisher_code,name,method,destination,amount_usd'];
        for (const i of items) {
          csvLines.push(
            `${i.displayCode},${JSON.stringify(i.name)},${i.method},${i.destination},${(i.amountMinor / 100).toFixed(2)}`,
          );
        }
        const csvContent = csvLines.join('\n');

        const batchIns = await client.query(
          `insert into public.payout_batches (account_id, created_by, status, total_minor, currency, csv_content)
           values ($1, $2, 'processing', $3, 'USD', $4) returning *`,
          [auth.accountId, auth.userId, totalMinor, csvContent],
        );
        const batch = batchIns.rows[0];

        for (const i of items) {
          await client.query(
            `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id, reason)
             values ($1, $2, 'payout', $3, 'USD', 'payout_batch', $4, $5)`,
            [auth.accountId, i.publisherId, -i.amountMinor, batch.id, `Payout batch ${batch.id}`],
          );
          await client.query(
            `update public.payout_requests set status = 'paid', batch_id = $1
             where account_id = $2 and publisher_id = $3 and status in ('requested', 'approved')`,
            [batch.id, auth.accountId, i.publisherId],
          );
        }

        await client.query(
          `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
           values ($1, $2, $3, 'finance.payout_batch_created', 'payout_batch', $4, $5, $6)`,
          [auth.accountId, auth.userId, auth.role, batch.id, JSON.stringify({ totalMinor, count: items.length }), req.ip],
        );

        await client.query('COMMIT');
        return reply.code(201).send({ batch, items, csvContent });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  );

  app.post(
    '/finance/payout-batches/:id/mark-paid',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const { data } = await supabaseAdmin
        .from('payout_batches')
        .update({ status: 'paid', paid_at: new Date().toISOString() })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!data) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Batch not found' } });
      return { batch: data };
    },
  );

  app.post(
    '/finance/adjustments',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = adjustmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Valid publisher, amount, and reason required' } });
      }

      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const pub = await client.query(
          `select id from public.publishers where account_id = $1 and id = $2 for update`,
          [auth.accountId, parsed.data.publisherId],
        );
        if (!pub.rows[0]) {
          await client.query('ROLLBACK');
          return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });
        }

        const refId = crypto.randomUUID();
        const ins = await client.query(
          `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id, reason)
           values ($1, $2, 'adjustment', $3, 'USD', 'manual_adjustment', $4, $5) returning *`,
          [auth.accountId, parsed.data.publisherId, parsed.data.amountMinor, refId, parsed.data.reason],
        );

        await client.query(
          `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, after, ip)
           values ($1, $2, $3, 'finance.adjustment', 'ledger_entry', $4, $5, $6)`,
          [auth.accountId, auth.userId, auth.role, ins.rows[0].id, JSON.stringify(parsed.data), req.ip],
        );

        await client.query('COMMIT');
        return reply.code(201).send({ entry: ins.rows[0] });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  );

  app.get(
    '/finance/invoices',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data } = await supabaseAdmin
        .from('invoices')
        .select('*, networks(name)')
        .eq('account_id', auth.accountId!)
        .eq('kind', 'operator_to_advertiser')
        .order('created_at', { ascending: false });
      return { data: data ?? [] };
    },
  );

  app.post(
    '/finance/invoices',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = invoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid invoice' } });
      }
      const num = `INV-${new Date().getUTCFullYear()}-${crypto.randomInt(1000, 9999)}`;
      const { data, error } = await supabaseAdmin
        .from('invoices')
        .insert({
          account_id: auth.accountId!,
          kind: 'operator_to_advertiser',
          number: num,
          network_id: parsed.data.networkId ?? null,
          period: parsed.data.period,
          amount_minor: parsed.data.amountMinor,
          status: 'open',
          due_at: parsed.data.dueAt ?? new Date(Date.now() + 14 * 86400_000).toISOString(),
        })
        .select('*')
        .single();
      if (error) throw error;
      return reply.code(201).send({ invoice: data });
    },
  );

  app.post(
    '/finance/invoices/:id/mark-paid',
    { preHandler: [requireAuth, requirePermission('finance:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as {
        tid?: string;
        senderBankName?: string;
        receiverBankName?: string;
        senderAccountNo?: string;
        receiverAccountNo?: string;
      };
      const { data: inv } = await supabaseAdmin
        .from('invoices')
        .update({ status: 'paid', paid_at: new Date().toISOString() })
        .eq('account_id', auth.accountId!)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (!inv) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Invoice not found' } });

      await supabaseAdmin.from('payments').insert({
        account_id: auth.accountId!,
        invoice_id: inv.id,
        direction: 'received',
        method: 'wire',
        reference: inv.number,
        tid: body.tid?.trim() ?? '',
        sender_bank_name: body.senderBankName?.trim() ?? '',
        receiver_bank_name: body.receiverBankName?.trim() ?? '',
        sender_account_no: body.senderAccountNo?.trim() ?? '',
        receiver_account_no: body.receiverAccountNo?.trim() ?? '',
        amount_minor: inv.amount_minor,
        currency: inv.currency,
      });
      return { invoice: inv };
    },
  );

  app.get(
    '/finance/payments',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data } = await supabaseAdmin
        .from('payments')
        .select('*')
        .eq('account_id', auth.accountId!)
        .order('at', { ascending: false });
      return { data: data ?? [] };
    },
  );

  app.post(
    '/finance/reconcile',
    { preHandler: [requireAuth, requirePermission('finance:read')] },
    async (req) => {
      const auth = req.auth!;
      const res = await pgPool.query(
        `select p.id, p.display_code,
                coalesce(sum(l.amount_minor), 0)::int as ledger_sum,
                coalesce(sum(case when l.type = 'conversion_payout' then l.amount_minor else 0 end), 0)::int as payouts_in,
                coalesce(sum(case when l.type = 'payout' then l.amount_minor else 0 end), 0)::int as payouts_out,
                coalesce(sum(case when l.type = 'adjustment' then l.amount_minor else 0 end), 0)::int as adjustments,
                coalesce(sum(case when l.type = 'reversal' then l.amount_minor else 0 end), 0)::int as reversals
         from public.publishers p
         left join public.ledger_entries l on l.publisher_id = p.id
         where p.account_id = $1
         group by p.id, p.display_code`,
        [auth.accountId],
      );

      const mismatches = res.rows.filter(
        (r) =>
          Number(r.ledger_sum) !==
          Number(r.payouts_in) + Number(r.payouts_out) + Number(r.adjustments) + Number(r.reversals),
      );
      return { checked: res.rowCount ?? 0, mismatches: mismatches.length };
    },
  );
}
