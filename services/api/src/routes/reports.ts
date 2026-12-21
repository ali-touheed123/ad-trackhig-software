import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import type PDFDocumentType from 'pdfkit';
import { z } from 'zod';
import { enqueueMailOutbox, writeAuditLog } from '../db/scoped.js';
import { pgPool, redis } from '../lib/clients.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { ALLOWED_DIMENSIONS, ALLOWED_METRICS, statsService } from '../services/stats.js';

const reportRunSchema = z.object({
  groupBy: z.array(z.enum(ALLOWED_DIMENSIONS)).max(3).default(['date']),
  metrics: z.array(z.enum(ALLOWED_METRICS)).min(1).default(['clicks', 'conversions', 'revenueMinor', 'payoutMinor', 'profitMinor']),
  filters: z
    .object({
      offerId: z.string().optional(),
      publisherId: z.string().optional(),
      networkId: z.string().optional(),
      country: z.string().optional(),
      device: z.string().optional(),
    })
    .optional(),
  range: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  tz: z.string().default('America/New_York'),
  compare: z.boolean().default(false),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(50),
});

const savedReportSchema = z.object({
  name: z.string().min(2).max(120),
  config: z.record(z.unknown()),
});

const scheduleReportSchema = z.object({
  name: z.string().min(2).max(120),
  config: z.record(z.unknown()),
  schedule: z.object({
    frequency: z.enum(['daily', 'weekly', 'monthly']),
    emails: z.array(z.string().email()).min(1),
    format: z.enum(['csv', 'xlsx', 'pdf']),
  }),
});

export async function reportRoutes(app: FastifyInstance) {
  app.get(
    '/overview',
    { preHandler: [requireAuth, requirePermission('overview:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) return reply.code(400).send({ error: { code: 'MISSING_ACCOUNT', message: 'Account required' } });

      const q = req.query as { from?: string; to?: string; tz?: string; granularity?: string };
      const today = new Date().toISOString().slice(0, 10);
      const sevenDaysAgo = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
      const from = q.from || sevenDaysAgo;
      const to = q.to || today;
      const tz = q.tz || 'America/New_York';
      const trendDim = q.granularity === 'hour' ? 'hour' : 'date';

      const overviewCacheKey = `cache:overview:${auth.accountId}:${from}:${to}:${tz}:${trendDim}`;
      try {
        if (redis.status === 'wait') await redis.connect().catch(() => undefined);
        const cachedOverview = await redis.get(overviewCacheKey);
        if (cachedOverview) return JSON.parse(cachedOverview);
      } catch {
        // continue without cache
      }

      const [kpiRes, trendRes, topOffersRes, topPubsRes] = await Promise.all([
        statsService.query({
          accountId: auth.accountId,
          groupBy: [],
          metrics: ['clicks', 'conversions', 'cr', 'revenueMinor', 'payoutMinor', 'profitMinor', 'marginPct'],
          from,
          to,
          tz,
          compare: true,
        }),
        statsService.query({
          accountId: auth.accountId,
          groupBy: [trendDim],
          metrics: ['clicks', 'conversions', 'revenueMinor', 'profitMinor'],
          from,
          to,
          tz,
          pageSize: 100,
        }),
        statsService.query({
          accountId: auth.accountId,
          groupBy: ['offer'],
          metrics: ['clicks', 'conversions', 'revenueMinor', 'profitMinor'],
          from,
          to,
          tz,
          pageSize: 5,
        }),
        statsService.query({
          accountId: auth.accountId,
          groupBy: ['publisher'],
          metrics: ['clicks', 'conversions', 'revenueMinor', 'payoutMinor'],
          from,
          to,
          tz,
          pageSize: 5,
        }),
      ]);

      // Enrich top offers & publishers with names from Postgres
      const offerIds = topOffersRes.rows.map((r) => r.dimensions.offer).filter(Boolean);
      const pubIds = topPubsRes.rows.map((r) => r.dimensions.publisher).filter(Boolean);

      const [offerMeta, pubMeta, expOffers, failDomains, failPostbacks] = await Promise.all([
        offerIds.length
          ? supabaseAdmin.from('offers').select('id, name, display_code').in('id', offerIds)
          : Promise.resolve({ data: [] }),
        pubIds.length
          ? supabaseAdmin.from('publishers').select('id, name, display_code').in('id', pubIds)
          : Promise.resolve({ data: [] }),
        supabaseAdmin
          .from('offers')
          .select('id, name, display_code, expires_at')
          .eq('account_id', auth.accountId)
          .eq('status', 'active')
          .gte('expires_at', new Date().toISOString())
          .lte('expires_at', new Date(Date.now() + 3 * 86400_000).toISOString())
          .limit(5),
        supabaseAdmin
          .from('domains')
          .select('id, name, status')
          .eq('account_id', auth.accountId)
          .eq('status', 'failing')
          .limit(5),
        supabaseAdmin
          .from('conversions')
          .select('id, click_id')
          .eq('account_id', auth.accountId)
          .contains('forwarded_to_publisher', { status: 'failed' })
          .limit(5),
      ]);

      const offerMap = new Map((offerMeta.data ?? []).map((o) => [o.id, o]));
      const pubMap = new Map((pubMeta.data ?? []).map((p) => [p.id, p]));

      const payload = {
        kpis: kpiRes.totals,
        previousKpis: kpiRes.previousTotals,
        deltas: kpiRes.deltas,
        trend: trendRes.rows.map((r) => ({
          bucket: r.dimensions[trendDim] ?? '',
          clicks: r.clicks,
          conversions: r.conversions,
          revenueMinor: r.revenueMinor,
          profitMinor: r.profitMinor,
        })),
        topOffers: topOffersRes.rows.map((r) => {
          const m = offerMap.get(r.dimensions.offer ?? '');
          return {
            offerId: r.dimensions.offer,
            name: m?.name ?? r.dimensions.offer,
            displayCode: m?.display_code ?? '',
            clicks: r.clicks,
            conversions: r.conversions,
            revenueMinor: r.revenueMinor,
            profitMinor: r.profitMinor,
          };
        }),
        topPublishers: topPubsRes.rows.map((r) => {
          const p = pubMap.get(r.dimensions.publisher ?? '');
          return {
            publisherId: r.dimensions.publisher,
            name: p?.name ?? r.dimensions.publisher,
            displayCode: p?.display_code ?? '',
            clicks: r.clicks,
            conversions: r.conversions,
            revenueMinor: r.revenueMinor,
            payoutMinor: r.payoutMinor,
          };
        }),
        alerts: {
          expiringOffers: expOffers.data ?? [],
          failingDomains: failDomains.data ?? [],
          postbackFailures: failPostbacks.data ?? [],
        },
      };
      await redis.set(overviewCacheKey, JSON.stringify(payload), 'EX', 45).catch(() => undefined);
      return payload;
    },
  );

  app.post(
    '/reports/run',
    { preHandler: [requireAuth, requirePermission('reports:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = reportRunSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid report query', fields: parsed.error.flatten().fieldErrors },
        });
      }

      const d = parsed.data;
      const result = await statsService.query({
        accountId: auth.accountId!,
        groupBy: d.groupBy,
        metrics: d.metrics,
        from: d.range.from,
        to: d.range.to,
        tz: d.tz,
        filters: d.filters,
        compare: d.compare,
        page: d.page,
        pageSize: d.pageSize,
      });

      // Enrich rows with Approved vs Unchecked (pending) conversion counts & Share %
      const dim = d.groupBy.length === 1 ? d.groupBy[0] : null;
      const splitMap = new Map<string, { approved: number; unchecked: number }>();
      let totalApproved = 0;
      let totalUnchecked = 0;

      if (dim && ['offer', 'publisher', 'network', 'date'].includes(dim)) {
        const expr =
          dim === 'offer'
            ? 'offer_id::text'
            : dim === 'publisher'
              ? 'publisher_id::text'
              : dim === 'network'
                ? 'network_id::text'
                : "to_char(at at time zone $4, 'YYYY-MM-DD')";
        const params: unknown[] = [auth.accountId, d.range.from, `${d.range.to}T23:59:59.999Z`];
        if (dim === 'date') params.push(d.tz);
        const convRes = await pgPool
          .query(
            `select ${expr} as dim_key,
                    count(*) filter (where status = 'approved')::int as approved,
                    count(*) filter (where status = 'pending')::int as unchecked
             from public.conversions
             where account_id = $1 and at >= $2::timestamptz and at <= $3::timestamptz
             group by 1`,
            params,
          )
          .catch(() => ({ rows: [] }));
        for (const r of convRes.rows) {
          const k = String(r.dim_key ?? '');
          const app = Number(r.approved ?? 0);
          const unchk = Number(r.unchecked ?? 0);
          splitMap.set(k, { approved: app, unchecked: unchk });
          totalApproved += app;
          totalUnchecked += unchk;
        }
      }

      const totalConvs = Math.max(1, Number(result.totals?.conversions ?? 0));
      const enrichedRows = result.rows.map((row) => {
        const key = dim ? String(row.dimensions[dim] ?? '') : '';
        const split = splitMap.get(key);
        const approved = split?.approved ?? row.conversions;
        const unchecked = split?.unchecked ?? 0;
        const sharePct =
          Number(result.totals?.conversions ?? 0) > 0
            ? Math.round((row.conversions / totalConvs) * 1000) / 10
            : 0;
        return {
          ...row,
          approvedConversions: approved,
          uncheckedConversions: unchecked,
          sharePct,
        };
      });

      return {
        ...result,
        rows: enrichedRows,
        totals: {
          ...result.totals,
          approvedConversions: totalApproved || Number(result.totals?.conversions ?? 0),
          uncheckedConversions: totalUnchecked,
        },
      };
    },
  );

  app.get(
    '/reports/saved',
    { preHandler: [requireAuth, requirePermission('reports:read')] },
    async (req) => {
      const auth = req.auth!;
      const { data, error } = await supabaseAdmin
        .from('saved_reports')
        .select('*')
        .eq('account_id', auth.accountId!)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return { data: data ?? [] };
    },
  );

  app.post(
    '/reports/saved',
    { preHandler: [requireAuth, requirePermission('reports:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = savedReportSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid saved report' } });
      }
      const { data, error } = await supabaseAdmin
        .from('saved_reports')
        .insert({
          account_id: auth.accountId!,
          created_by: auth.userId,
          name: parsed.data.name,
          config: parsed.data.config,
        })
        .select('*')
        .single();
      if (error) throw error;
      return reply.code(201).send({ report: data });
    },
  );

  app.delete(
    '/reports/saved/:id',
    { preHandler: [requireAuth, requirePermission('reports:read')] },
    async (req) => {
      const auth = req.auth!;
      const { id } = req.params as { id: string };
      await supabaseAdmin
        .from('saved_reports')
        .delete()
        .eq('account_id', auth.accountId!)
        .eq('id', id);
      return { ok: true };
    },
  );

  app.post(
    '/reports/export',
    { preHandler: [requireAuth, requirePermission('reports:export')] },
    async (req, reply) => {
      const auth = req.auth!;
      const body = req.body as { format?: 'csv' | 'xlsx' | 'pdf' } & Record<string, unknown>;
      const format = body.format ?? 'csv';
      const parsed = reportRunSchema.safeParse(body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid export query' } });
      }
      const d = parsed.data;
      const result = await statsService.query({
        accountId: auth.accountId!,
        groupBy: d.groupBy,
        metrics: d.metrics,
        from: d.range.from,
        to: d.range.to,
        tz: d.tz,
        filters: d.filters,
        page: 1,
        pageSize: 200,
      });

      const headers = [...d.groupBy, ...d.metrics];

      if (format === 'csv') {
        const lines = [headers.join(',')];
        for (const r of result.rows) {
          const vals = [
            ...d.groupBy.map((g) => JSON.stringify(r.dimensions[g] ?? '')),
            ...d.metrics.map((m) => String((r as unknown as Record<string, unknown>)[m] ?? 0)),
          ];
          lines.push(vals.join(','));
        }
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', 'attachment; filename="report.csv"')
          .send(lines.join('\n'));
      }

      if (format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Report');
        ws.addRow(headers);
        for (const r of result.rows) {
          ws.addRow([
            ...d.groupBy.map((g) => r.dimensions[g] ?? ''),
            ...d.metrics.map((m) => Number((r as unknown as Record<string, unknown>)[m] ?? 0)),
          ]);
        }
        const buf = await wb.xlsx.writeBuffer();
        return reply
          .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          .header('Content-Disposition', 'attachment; filename="report.xlsx"')
          .send(Buffer.from(buf));
      }

      // PDF export via pdfkit (lazy-loaded to avoid CJS/ESM fontkit issue at startup)
      const pdfkitMod = await (
        Function('return import("pdfkit")') as () => Promise<{ default: typeof PDFDocumentType }>
      )();
      const PDFDocument = pdfkitMod.default;
      const pdfBuf = await new Promise<Buffer>((resolve) => {
        const doc = new PDFDocument({ margin: 36, size: 'A4' });
        const chunks: Buffer[] = [];
        doc.on('data', (c: Buffer) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));

        doc.fontSize(16).text('Brand Analytics — Performance Report');
        doc.fontSize(10).text(`Range: ${d.range.from} to ${d.range.to} (${d.tz})`);
        doc.moveDown();
        doc.fontSize(9).text(headers.join(' | '));
        doc.moveDown(0.5);
        for (const r of result.rows.slice(0, 60)) {
          const line = [
            ...d.groupBy.map((g) => r.dimensions[g] ?? ''),
            ...d.metrics.map((m) => String((r as unknown as Record<string, unknown>)[m] ?? 0)),
          ].join(' | ');
          doc.text(line);
        }
        doc.end();
      });

      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', 'attachment; filename="report.pdf"')
        .send(pdfBuf);
    },
  );

  app.post(
    '/reports/schedule',
    { preHandler: [requireAuth, requirePermission('reports:export')] },
    async (req, reply) => {
      const auth = req.auth!;
      const parsed = scheduleReportSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid schedule' } });
      }
      const { data, error } = await supabaseAdmin
        .from('saved_reports')
        .insert({
          account_id: auth.accountId!,
          created_by: auth.userId,
          name: parsed.data.name,
          config: parsed.data.config,
          schedule: parsed.data.schedule,
        })
        .select('*')
        .single();
      if (error) throw error;

      await enqueueMailOutbox({
        accountId: auth.accountId!,
        toEmail: parsed.data.schedule.emails.join(','),
        subject: `Scheduled report created: ${parsed.data.name}`,
        body: `Frequency: ${parsed.data.schedule.frequency}, Format: ${parsed.data.schedule.format}`,
        meta: { type: 'report_schedule_confirm', savedReportId: data.id },
      });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'report.scheduled',
        entityType: 'saved_report',
        entityId: data.id,
        after: data,
        ip: req.ip,
      });

      return reply.code(201).send({ report: data });
    },
  );
}
