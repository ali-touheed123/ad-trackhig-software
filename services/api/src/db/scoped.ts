import { env } from '../lib/env.js';
import { supabaseAdmin } from '../lib/supabase.js';

export interface AuditEntryInput {
  accountId: string | null;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string;
}

export async function writeAuditLog(entry: AuditEntryInput): Promise<void> {
  const { error } = await supabaseAdmin.from('audit_logs').insert({
    account_id: entry.accountId,
    actor_id: entry.actorId,
    actor_role: entry.actorRole,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    before: entry.before ?? null,
    after: entry.after ?? null,
    ip: entry.ip ?? '',
  });
  if (error) {
    throw new Error(`Failed to write audit log: ${error.message}`);
  }
}

export async function enqueueMailOutbox(input: {
  accountId: string | null;
  toEmail: string;
  subject: string;
  body: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  const meta: Record<string, unknown> = { ...(input.meta ?? {}) };
  if (env.resendApiKey && input.toEmail && !input.toEmail.endsWith('.local')) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.resendFromEmail,
          to: [input.toEmail],
          subject: input.subject,
          text: input.body,
        }),
        signal: AbortSignal.timeout(5000),
      });
      const resBody = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      meta.resendStatus = res.status;
      if (resBody.id) meta.resendId = resBody.id;
      if (!res.ok && resBody.message) meta.resendError = resBody.message;
    } catch (err) {
      meta.resendError = err instanceof Error ? err.message : 'send_failed';
    }
  }

  const { error } = await supabaseAdmin.from('mail_outbox').insert({
    account_id: input.accountId,
    to_email: input.toEmail,
    subject: input.subject,
    body: input.body,
    meta,
  });
  if (error) {
    throw new Error(`Failed to write mail_outbox: ${error.message}`);
  }
}

/**
 * Account-scoped data access helper.
 * Every query is strictly bound to `accountId` so route handlers cannot leak across tenants.
 */
export function forAccount(accountId: string) {
  return {
    accountId,

    async getAccount() {
      const { data, error } = await supabaseAdmin
        .from('accounts')
        .select('*')
        .eq('id', accountId)
        .single();
      if (error) throw error;
      return data;
    },

    async listApplications(opts: { page: number; pageSize: number; q?: string; status?: string }) {
      let query = supabaseAdmin
        .from('publisher_applications')
        .select('*', { count: 'exact' })
        .eq('account_id', accountId)
        .order('created_at', { ascending: false });

      if (opts.status) {
        query = query.eq('status', opts.status);
      }
      if (opts.q) {
        query = query.or(
          `name.ilike.%${opts.q}%,company.ilike.%${opts.q}%,email.ilike.%${opts.q}%,application_code.ilike.%${opts.q}%`,
        );
      }

      const from = (opts.page - 1) * opts.pageSize;
      const to = from + opts.pageSize - 1;
      const { data, error, count } = await query.range(from, to);
      if (error) throw error;
      return { data: data ?? [], total: count ?? 0 };
    },

    async getApplicationById(id: string) {
      const { data, error } = await supabaseAdmin
        .from('publisher_applications')
        .select('*')
        .eq('account_id', accountId)
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },

    async updateApplication(id: string, patch: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin
        .from('publisher_applications')
        .update(patch)
        .eq('account_id', accountId)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return data;
    },

    async countPublishers(): Promise<number> {
      const { count, error } = await supabaseAdmin
        .from('publishers')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId);
      if (error) throw error;
      return count ?? 0;
    },

    async createPublisher(row: Record<string, unknown>) {
      const { data, error } = await supabaseAdmin
        .from('publishers')
        .insert({ ...row, account_id: accountId })
        .select('*')
        .single();
      if (error) throw error;
      return data;
    },
  };
}
