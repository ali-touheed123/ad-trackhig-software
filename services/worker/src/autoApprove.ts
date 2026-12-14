import type { Redis } from 'ioredis';
import type { Pool } from 'pg';

/**
 * Idempotently approves pending conversions whose fraud_score < threshold and hold_until <= now().
 * Writes ledger_entries + audit_logs in one Postgres transaction, then appends to events:conversion.
 */
export async function runAutoApprovalOnce(
  pg: Pool,
  redis: Redis,
  fraudThreshold = 0.4,
): Promise<number> {
  const client = await pg.connect();
  const approvedRows: Array<Record<string, unknown>> = [];

  try {
    await client.query('BEGIN');
    const sel = await client.query(
      `select * from public.conversions
       where status = 'pending'
         and fraud_score < $1
         and (hold_until is null or hold_until <= now())
       limit 500
       for update skip locked`,
      [fraudThreshold],
    );

    for (const row of sel.rows) {
      const upd = await client.query(
        `update public.conversions
         set status = 'approved', reason_code = 'auto_approved', reviewed_at = now()
         where id = $1 and status = 'pending'
         returning *`,
        [row.id],
      );
      if (!upd.rows[0]) continue;
      approvedRows.push(upd.rows[0]);

      await client.query(
        `insert into public.ledger_entries (account_id, publisher_id, type, amount_minor, currency, ref_type, ref_id)
         values ($1, $2, 'conversion_payout', $3, $4, 'conversion', $5)
         on conflict (account_id, type, ref_type, ref_id) do nothing`,
        [row.account_id, row.publisher_id, row.payout_minor, row.currency, row.id],
      );

      await client.query(
        `insert into public.audit_logs (account_id, actor_id, actor_role, action, entity_type, entity_id, before, after)
         values ($1, $2, 'system', 'conversion.auto_approved', 'conversion', $3, $4, $5)`,
        [
          row.account_id,
          row.publisher_id,
          row.id,
          JSON.stringify({ status: 'pending' }),
          JSON.stringify({ status: 'approved', reasonCode: 'auto_approved' }),
        ],
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  if (approvedRows.length > 0) {
    const pipe = redis.pipeline();
    const ver = Date.now();
    for (const r of approvedRows) {
      pipe.xadd(
        'events:conversion',
        '*',
        'payload',
        JSON.stringify({
          conversionId: r.id,
          clickId: r.click_id,
          accountId: r.account_id,
          offerId: r.offer_id,
          publisherId: r.publisher_id,
          subPublisherId: r.sub_publisher_id ?? '',
          networkId: r.network_id ?? '',
          status: 'approved',
          reasonCode: 'auto_approved',
          revenueMinor: r.revenue_minor,
          payoutMinor: r.payout_minor,
          currency: r.currency,
          ctitSeconds: r.ctit_seconds,
          fraudScore: r.fraud_score,
          version: ver,
          at: new Date(String(r.at)).toISOString(),
        }),
      );
    }
    await pipe.exec();
  }

  return approvedRows.length;
}
