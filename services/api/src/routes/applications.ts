import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { enqueueMailOutbox, forAccount, writeAuditLog } from '../db/scoped.js';
import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';

export async function applicationRoutes(app: FastifyInstance) {
  app.get(
    '/publisher-applications',
    { preHandler: [requireAuth, requirePermission('publishers:read')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({
          error: { code: 'MISSING_ACCOUNT', message: 'Account context required' },
        });
      }
      const query = req.query as { page?: string; pageSize?: string; q?: string; status?: string };
      const page = Math.max(1, Number(query.page ?? 1));
      const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 25)));
      const db = forAccount(auth.accountId);
      const res = await db.listApplications({
        page,
        pageSize,
        q: query.q,
        status: query.status,
      });
      return { data: res.data, page, pageSize, total: res.total };
    },
  );

  app.post(
    '/publisher-applications/:id/approve',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({
          error: { code: 'MISSING_ACCOUNT', message: 'Account context required' },
        });
      }
      const { id } = req.params as { id: string };
      const db = forAccount(auth.accountId);
      const existing = await db.getApplicationById(id);

      if (!existing) {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: 'Application not found' },
        });
      }
      if (existing.status !== 'pending') {
        return reply.code(409).send({
          error: { code: 'ALREADY_REVIEWED', message: 'Application already reviewed' },
        });
      }

      // Create Supabase Auth user (pending until invite accepted)
      const tempPassword = crypto.randomBytes(24).toString('hex');
      const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email: existing.email,
        password: tempPassword,
        email_confirm: false,
        app_metadata: { account_id: auth.accountId, role: 'publisher' },
      });

      if (authErr || !createdAuth.user) {
        return reply.code(400).send({
          error: {
            code: 'USER_CREATE_FAILED',
            message: authErr?.message ?? 'Unable to create publisher user',
          },
        });
      }

      const { error: userInsertErr } = await supabaseAdmin.from('users').insert({
        id: createdAuth.user.id,
        account_id: auth.accountId,
        email: existing.email,
        name: existing.name,
        role: 'publisher',
        status: 'pending',
      });
      if (userInsertErr) {
        return reply.code(500).send({
          error: { code: 'USER_INSERT_FAILED', message: userInsertErr.message },
        });
      }

      const pubCount = await db.countPublishers();
      const displayCode = `PUB-${200 + pubCount + 1}`;
      const publisher = await db.createPublisher({
        user_id: createdAuth.user.id,
        public_id: nanoid(12),
        display_code: displayCode,
        name: existing.name,
        company: existing.company,
        email: existing.email,
        type: 'publisher',
        status: 'pending',
      });

      await supabaseAdmin
        .from('users')
        .update({ publisher_id: publisher.id })
        .eq('id', createdAuth.user.id);

      const updatedApp = await db.updateApplication(id, {
        status: 'approved',
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString(),
      });

      const inviteToken = crypto.randomBytes(24).toString('hex');
      const inviteLink = `${env.corsOrigin}/accept-invite?token=${inviteToken}`;
      await enqueueMailOutbox({
        accountId: auth.accountId,
        toEmail: existing.email,
        subject: 'Your Brand Analytics publisher application was approved',
        body: `Accept your invite and set a password: ${inviteLink}`,
        meta: {
          type: 'publisher_invite',
          userId: createdAuth.user.id,
          publisherId: publisher.id,
          inviteToken,
          used: false,
        },
      });
      req.log.info({ applicationId: id, publisherId: publisher.id }, 'Publisher invite link generated');

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher_application.approved',
        entityType: 'publisher_application',
        entityId: id,
        before: { status: existing.status },
        after: { status: 'approved', publisherId: publisher.id },
        ip: req.ip,
      });

      return { application: updatedApp, publisher };
    },
  );

  app.post(
    '/publisher-applications/:id/reject',
    { preHandler: [requireAuth, requirePermission('publishers:write')] },
    async (req, reply) => {
      const auth = req.auth!;
      if (!auth.accountId) {
        return reply.code(400).send({
          error: { code: 'MISSING_ACCOUNT', message: 'Account context required' },
        });
      }
      const { id } = req.params as { id: string };
      const db = forAccount(auth.accountId);
      const existing = await db.getApplicationById(id);

      if (!existing) {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: 'Application not found' },
        });
      }

      const updatedApp = await db.updateApplication(id, {
        status: 'rejected',
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString(),
      });

      await writeAuditLog({
        accountId: auth.accountId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'publisher_application.rejected',
        entityType: 'publisher_application',
        entityId: id,
        before: { status: existing.status },
        after: { status: 'rejected' },
        ip: req.ip,
      });

      return { application: updatedApp };
    },
  );
}
