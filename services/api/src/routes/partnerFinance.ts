import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pgPool } from '../lib/clients.js';
import { encryptSecret, maskTail } from '../lib/crypto.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

const payoutMethodSchema = z.object({
  type: z.enum(['ach', 'wire', 'paypal', 'usdt_trc20']),
  accountHolder: z.string().min(2).max(120),
  bankName: z.string().max(120).optional().default(''),
  destination: z.string().min(4).max(200),
  routingOrSwift: z.string().max(40).optional(),
});

const requestPayoutSchema = z.object({
  amountMinor: z.number().int().positive().optional(),
});

export async function partnerFinanceRoutes(app: FastifyInstance) {
  app.get(
    '/partner/balance',
    { preHandler: [requireAuth, requirePermission('partner:payments')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.publisherId) {
        return reply.code(400).send({ error: { code: 'MISSING_PUBLISHER', message: 'Publisher profile required' } });
      }

      const [pubRes, balRes, pendRes, paidRes, reqsRes] = await Promise.all([
        supabaseAdmin
          .from('publishers')
          .select('id, payout_method, min_payout_minor, payout_cycle')
          .eq('id', auth.publisherId)
          .single(),
        pgPool.query(
          `select coalesce(sum(amount_minor), 0)::int as bal from public.ledger_entries where publisher_id = $1`,
          [auth.publisherId],
        ),
        pgPool.query(
          `select coalesce(sum(payout_minor), 0)::int as pending from public.conversions where publisher_id = $1 and status = 'pending'`,
          [auth.publisherId],
        ),
        pgPool.query(
          `select coalesce(sum(abs(amount_minor)), 0)::int as paid from public.ledger_entries where publisher_id = $1 and type = 'payout'`,
          [auth.publisherId],
        ),
        supabaseAdmin
          .from('payout_requests')
          .select('*')
          .eq('publisher_id', auth.publisherId)
          .order('created_at', { ascending: false }),
      ]);

      const pm = (pubRes.data?.payout_method ?? {}) as Record<string, unknown>;
      return {
        availableMinor: Number(balRes.rows[0]?.bal ?? 0),
        pendingReviewMinor: Number(pendRes.rows[0]?.pending ?? 0),
        totalPaidMinor: Number(paidRes.rows[0]?.paid ?? 0),
        minPayoutMinor: Number(pubRes.data?.min_payout_minor ?? 10000),
        payoutCycle: pubRes.data?.payout_cycle ?? 'net15',
        payoutMethod: pm.type
          ? {
              type: String(pm.type),
              accountHolder: String(pm.accountHolder ?? ''),
              bankName: String(pm.bankName ?? ''),
              masked: String(pm.masked ?? '••••'),
            }
          : null,
        history: reqsRes.data ?? [],
      };
    },
  );

  app.put(
    '/partner/payout-method',
    { preHandler: [requireAuth, requirePermission('partner:payments')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = payoutMethodSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid payout method details' } });
      }

      if (parsed.data.type === 'usdt_trc20' && !parsed.data.destination.startsWith('T')) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'USDT TRC-20 address must start with T' } });
      }
      if (parsed.data.type === 'paypal' && !parsed.data.destination.includes('@')) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Enter a valid PayPal email' } });
      }

      const masked = maskTail(parsed.data.destination);
      const encrypted = encryptSecret(
        JSON.stringify({
          destination: parsed.data.destination,
          routingOrSwift: parsed.data.routingOrSwift ?? '',
        }),
      );

      await supabaseAdmin
        .from('publishers')
        .update({
          payout_method: {
            type: parsed.data.type,
            accountHolder: parsed.data.accountHolder,
            bankName: parsed.data.bankName ?? '',
            masked,
            encrypted,
          },
        })
        .eq('id', auth.publisherId!);

      return {
        ok: true,
        payoutMethod: {
          type: parsed.data.type,
          accountHolder: parsed.data.accountHolder,
          bankName: parsed.data.bankName ?? '',
          masked,
        },
      };
    },
  );

  app.post(
    '/partner/payout-requests',
    { preHandler: [requireAuth, requirePermission('partner:payments')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = requestPayoutSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid amount' } });
      }

      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const pubRes = await client.query(
          `select id, account_id, payout_method, min_payout_minor from public.publishers where id = $1 for update`,
          [auth.publisherId],
        );
        const pub = pubRes.rows[0];
        if (!pub) {
          await client.query('ROLLBACK');
          return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Publisher not found' } });
        }

        const pm = (pub.payout_method ?? {}) as Record<string, unknown>;
        if (!pm.type) {
          await client.query('ROLLBACK');
          return reply.code(400).send({ error: { code: 'NO_PAYOUT_METHOD', message: 'Configure a payout method first' } });
        }

        const balRes = await client.query(
          `select coalesce(sum(amount_minor), 0)::int as bal from public.ledger_entries where publisher_id = $1`,
          [auth.publisherId],
        );
        const available = Number(balRes.rows[0]?.bal ?? 0);
        const minPayout = Number(pub.min_payout_minor ?? 10000);
        const amount = parsed.data.amountMinor ?? available;

        if (available < minPayout || amount < minPayout) {
          await client.query('ROLLBACK');
          return reply.code(400).send({
            error: { code: 'BELOW_MINIMUM', message: `Minimum payout threshold is ${(minPayout / 100).toFixed(2)}` },
          });
        }
        if (amount > available) {
          await client.query('ROLLBACK');
          return reply.code(400).send({ error: { code: 'INSUFFICIENT_BALANCE', message: 'Amount exceeds available balance' } });
        }

        const acctRes = await client.query(
          `select currency from public.accounts where id = $1`,
          [pub.account_id],
        );
        const currency = String(acctRes.rows[0]?.currency ?? 'PKR');

        const ins = await client.query(
          `insert into public.payout_requests
             (account_id, publisher_id, amount_minor, currency, method, status, receiver_bank_name, receiver_account_no)
           values ($1, $2, $3, $4, $5, 'requested', $6, $7) returning *`,
          [
            pub.account_id,
            pub.id,
            amount,
            currency,
            String(pm.type),
            String(pm.bankName ?? ''),
            String(pm.masked ?? ''),
          ],
        );

        await client.query('COMMIT');
        return reply.code(201).send({ request: ins.rows[0] });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  );
}
