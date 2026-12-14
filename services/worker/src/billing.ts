import type { Redis } from 'ioredis';
import type { Pool } from 'pg';

export async function runMonthlyBillingTick(pg: Pool, redis: Redis, now = new Date()): Promise<{ generated: number; overdueMarked: number }> {
  const yyyymm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  let generated = 0;

  // Generate monthly invoices on the 1st of the month (guarded by Redis lock)
  if (now.getUTCDate() === 1) {
    const lockKey = `lock:billing:generate:${yyyymm}`;
    const ok = await redis.set(lockKey, '1', 'EX', 3600, 'NX');
    if (ok === 'OK') {
      const periodStart = `${yyyymm}-01`;
      const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
        .toISOString()
        .slice(0, 10);
      const dueAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15)).toISOString();

      const accts = await pg.query(
        `select a.id, a.display_code, a.plan_id, p.price_minor, p.currency
         from public.accounts a
         join public.plans p on p.id = a.plan_id
         where a.status in ('active', 'trial') and p.price_minor > 0`,
      );
      for (const a of accts.rows as Array<{
        id: string;
        display_code: string;
        plan_id: string;
        price_minor: number;
        currency: string;
      }>) {
        const invCode = `PINV-${yyyymm.replace('-', '')}-${a.display_code}`;
        const res = await pg.query(
          `insert into public.platform_invoices
             (display_code, account_id, plan_id, period_start, period_end, amount_minor, currency, status, due_at)
           values ($1, $2, $3, $4::date, $5::date, $6, $7, 'open', $8::timestamptz)
           on conflict (account_id, period_start) do nothing`,
          [invCode, a.id, a.plan_id, periodStart, periodEnd, a.price_minor, a.currency, dueAt],
        );
        if ((res.rowCount ?? 0) > 0) generated++;
      }
    }
  }

  // Mark past-due open invoices as overdue
  const overdueRes = await pg.query(
    `update public.platform_invoices
     set status = 'overdue'
     where status = 'open' and due_at < now()`,
  );

  return { generated, overdueMarked: overdueRes.rowCount ?? 0 };
}
