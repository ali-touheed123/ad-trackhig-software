import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as PgClient } from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { env } from './lib/env.js';
import { supabaseAdmin } from './lib/supabase.js';

let app: FastifyInstance;

async function apiLogin(email: string, password = 'BrandLocal!2026') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  return { status: res.statusCode, body: res.json() };
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('Phase 2: Auth, RBAC & Multi-Tenancy RLS', () => {
  it('enforces Postgres RLS isolation across accounts for SELECT, INSERT, UPDATE, DELETE', async () => {
    const { data: accts } = await supabaseAdmin
      .from('accounts')
      .select('id, display_code')
      .in('display_code', ['TEN-101', 'TEN-102']);
    const acctA = accts!.find((a) => a.display_code === 'TEN-101')!;
    const acctB = accts!.find((a) => a.display_code === 'TEN-102')!;

    const { data: pubB } = await supabaseAdmin
      .from('publishers')
      .select('id')
      .eq('account_id', acctB.id)
      .limit(1)
      .single();

    const pg = new PgClient({ connectionString: env.databaseUrl });
    await pg.connect();
    try {
      await pg.query('BEGIN');
      await pg.query('SET LOCAL ROLE authenticated');
      const claims = JSON.stringify({
        sub: '00000000-0000-0000-0000-000000000001',
        role: 'authenticated',
        account_id: acctA.id,
        user_role: 'manager',
      });
      await pg.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);

      // Cannot SELECT Account B publishers
      const selB = await pg.query('SELECT id FROM public.publishers WHERE account_id = $1', [
        acctB.id,
      ]);
      expect(selB.rowCount).toBe(0);

      // Can SELECT Account A publishers
      const selA = await pg.query('SELECT id FROM public.publishers WHERE account_id = $1', [
        acctA.id,
      ]);
      expect(selA.rowCount).toBeGreaterThan(0);

      // Cannot INSERT into Account B
      await pg.query('SAVEPOINT sp_insert');
      await expect(
        pg.query(
          `INSERT INTO public.publishers (account_id, public_id, display_code, name, email)
           VALUES ($1, 'forged_pub_id', 'PUB-999', 'Forged', 'forged@example.com')`,
          [acctB.id],
        ),
      ).rejects.toThrow();
      await pg.query('ROLLBACK TO SAVEPOINT sp_insert');

      // Cannot UPDATE Account B publisher
      const updB = await pg.query(
        `UPDATE public.publishers SET name = 'Hacked' WHERE id = $1 RETURNING id`,
        [pubB!.id],
      );
      expect(updB.rowCount).toBe(0);

      // Cannot DELETE Account B publisher
      const delB = await pg.query(`DELETE FROM public.publishers WHERE id = $1 RETURNING id`, [
        pubB!.id,
      ]);
      expect(delB.rowCount).toBe(0);

      await pg.query('ROLLBACK');
    } finally {
      await pg.end();
    }
  });

  it('prevents manager of Account A from accessing Account B applications via API', async () => {
    const loginA = await apiLogin('manager@hadicpa.local');
    expect(loginA.status).toBe(200);

    const { data: appB } = await supabaseAdmin
      .from('publisher_applications')
      .select('id')
      .eq('application_code', 'APP-2026-1002')
      .single();

    const approveCross = await app.inject({
      method: 'POST',
      url: `/api/v1/publisher-applications/${appB!.id}/approve`,
      headers: { authorization: `Bearer ${loginA.body.accessToken}` },
    });
    expect(approveCross.statusCode).toBe(404);
  });

  it('blocks publishers from calling operator endpoints', async () => {
    const pubLogin = await apiLogin('pub1@hadicpa.local');
    expect(pubLogin.status).toBe(200);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/publisher-applications',
      headers: { authorization: `Bearer ${pubLogin.body.accessToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('handles public apply -> honeypot -> approve -> pending block -> accept-invite -> login', async () => {
    // Honeypot check
    const hpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/applications',
      payload: {
        name: 'Bot',
        company: 'Spam Co',
        email: 'bot@spam.example.com',
        trafficSources: ['Search'],
        estimatedMonthlyClicks: '10k',
        website_hp: 'http://spam.example.com',
      },
    });
    expect(hpRes.statusCode).toBe(201);

    const uniqueEmail = `newpub_${Date.now()}@example.com`;
    const applyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/applications',
      payload: {
        name: 'Jordan Vance',
        company: 'Harborline Digital',
        email: uniqueEmail,
        website: 'https://harborlinedigital.example.com',
        trafficSources: ['Search', 'Social'],
        estimatedMonthlyClicks: '50,000 – 250,000 clicks / mo',
        accountCode: 'TEN-101',
      },
    });
    expect(applyRes.statusCode).toBe(201);
    const createdApp = applyRes.json();
    expect(createdApp.applicationCode).toMatch(/^APP-\d{4}-\d{4}$/);

    // Approve as Account A owner
    const ownerLogin = await apiLogin('owner@hadicpa.local');
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/publisher-applications/${createdApp.id}/approve`,
      headers: { authorization: `Bearer ${ownerLogin.body.accessToken}` },
    });
    expect(approveRes.statusCode, JSON.stringify(approveRes.json())).toBe(200);
    const { publisher } = approveRes.json();

    // Pending publisher cannot log in yet
    const pendingLogin = await apiLogin(uniqueEmail, 'SomeTempPass123!');
    expect(pendingLogin.status).toBe(401);

    // Fetch invite token from mail_outbox and accept invite
    const { data: mailRow } = await supabaseAdmin
      .from('mail_outbox')
      .select('meta')
      .eq('to_email', uniqueEmail)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    const inviteToken = (mailRow!.meta as { inviteToken: string }).inviteToken;
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      payload: { token: inviteToken, password: 'NewPublisherPass!2026' },
    });
    expect(acceptRes.statusCode).toBe(200);

    // Now publisher can log in
    const activeLogin = await apiLogin(uniqueEmail, 'NewPublisherPass!2026');
    expect(activeLogin.status).toBe(200);
    expect(activeLogin.body.user.role).toBe('publisher');

    // Cleanup test user/publisher/application
    await supabaseAdmin.from('publishers').delete().eq('id', publisher.id);
    await supabaseAdmin.from('users').delete().eq('id', activeLogin.body.user.id);
    await supabaseAdmin.from('publisher_applications').delete().eq('id', createdApp.id);
    await supabaseAdmin.auth.admin.deleteUser(activeLogin.body.user.id);
  });

  it('rejects revoked sessions', async () => {
    const login = await apiLogin('manager@hadicpa.local');
    expect(login.status).toBe(200);
    const headers = {
      authorization: `Bearer ${login.body.accessToken}`,
      'x-session-id': login.body.sessionId,
    };

    const meBefore = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers });
    expect(meBefore.statusCode).toBe(200);

    const logoutRes = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers });
    expect(logoutRes.statusCode).toBe(200);

    const meAfter = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers });
    expect(meAfter.statusCode).toBe(401);
  });

  it('blocks 2FA-required roles without aal2', async () => {
    const { data: acct } = await supabaseAdmin
      .from('accounts')
      .select('id')
      .eq('display_code', 'TEN-101')
      .single();

    await supabaseAdmin
      .from('accounts')
      .update({ two_factor_required_roles: ['finance'] })
      .eq('id', acct!.id);

    try {
      const login = await apiLogin('finance@hadicpa.local');
      expect(login.status).toBe(200);
      expect(login.body.mfaRequired).toBe(true);

      const sessionsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/sessions',
        headers: { authorization: `Bearer ${login.body.accessToken}` },
      });
      expect(sessionsRes.statusCode).toBe(403);
      expect(sessionsRes.json().error.code).toBe('MFA_REQUIRED');
    } finally {
      await supabaseAdmin
        .from('accounts')
        .update({ two_factor_required_roles: [] })
        .eq('id', acct!.id);
    }
  });
});
