import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { nanoid } from 'nanoid';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
} else {
  dotenv.config();
}

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const DEFAULT_PW = 'BrandLocal!2026';

if (!SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const resetMode = process.argv.includes('--reset');

async function ensureAuthUser(
  email: string,
  name: string,
  role: string,
  accountId: string | null,
  status = 'active',
) {
  const { data: listData } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
  const existing = listData?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());

  let userId: string;
  if (existing) {
    userId = existing.id;
    await supabase.auth.admin.updateUserById(userId, {
      password: DEFAULT_PW,
      email_confirm: true,
      app_metadata: { account_id: accountId, role },
    });
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password: DEFAULT_PW,
      email_confirm: true,
      app_metadata: { account_id: accountId, role },
    });
    if (error || !data.user) {
      throw new Error(`Failed to create auth user ${email}: ${error?.message}`);
    }
    userId = data.user.id;
  }

  await supabase.from('users').upsert(
    {
      id: userId,
      account_id: accountId,
      email,
      name,
      role,
      status,
    },
    { onConflict: 'id' },
  );

  return userId;
}

async function main() {
  if (resetMode) {
    console.log('Resetting seeded tables...');
    await supabase.from('offer_assignments').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('offers').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('domains').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('networks').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('audit_logs').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('mail_outbox').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('sessions').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('user_backup_codes').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('publisher_applications').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('publishers').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('users').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('accounts').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await supabase.from('plans').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  }

  // 1. Default Plan
  const { data: plan, error: planErr } = await supabase
    .from('plans')
    .upsert(
      {
        name: 'Growth',
        price_minor: 49900,
        currency: 'USD',
        monthly_click_quota: 5000000,
        domain_limit: 10,
        publisher_limit: 100,
        ai_assistant: 'included',
      },
      { onConflict: 'name' },
    )
    .select('*')
    .single();
  if (planErr || !plan) throw new Error(`Plan upsert failed: ${planErr?.message}`);

  // 2. Platform Owner
  await ensureAuthUser('platform@brand.local', 'Platform Owner', 'platform_owner', null);

  // 3. Two Operator Accounts
  const operators = [
    {
      displayCode: 'TEN-101',
      name: 'HadiCPA',
      brandName: 'HadiCPA',
      slug: 'hadicpa',
      appCode: 'APP-2026-1001',
    },
    {
      displayCode: 'TEN-102',
      name: 'ApexLeads',
      brandName: 'ApexLeads',
      slug: 'apexleads',
      appCode: 'APP-2026-1002',
    },
  ];

  const credentials: Array<{ role: string; account: string; email: string; password: string }> = [
    { role: 'platform_owner', account: 'PLATFORM', email: 'platform@brand.local', password: DEFAULT_PW },
  ];

  for (const op of operators) {
    const { data: acct, error: acctErr } = await supabase
      .from('accounts')
      .upsert(
        {
          display_code: op.displayCode,
          name: op.name,
          brand_name: op.brandName,
          status: 'active',
          plan_id: plan.id,
          currency: 'USD',
          default_timezone: 'America/New_York',
        },
        { onConflict: 'display_code' },
      )
      .select('*')
      .single();
    if (acctErr || !acct) throw new Error(`Account upsert failed: ${acctErr?.message}`);

    const staff = [
      { role: 'owner', name: `${op.name} Owner`, email: `owner@${op.slug}.local` },
      { role: 'manager', name: `${op.name} Manager`, email: `manager@${op.slug}.local` },
      { role: 'finance', name: `${op.name} Finance`, email: `finance@${op.slug}.local` },
    ];
    for (const s of staff) {
      await ensureAuthUser(s.email, s.name, s.role, acct.id);
      credentials.push({ role: s.role, account: op.displayCode, email: s.email, password: DEFAULT_PW });
    }

    // 3 publishers (including 1 sub-publisher)
    const pub1Email = `pub1@${op.slug}.local`;
    const pub1UserId = await ensureAuthUser(pub1Email, `${op.name} Pub 1`, 'publisher', acct.id);
    const { data: pub1 } = await supabase
      .from('publishers')
      .upsert(
        {
          account_id: acct.id,
          user_id: pub1UserId,
          public_id: `pub1_${op.slug}_${nanoid(6)}`,
          display_code: 'PUB-201',
          name: `${op.name} Publisher 1`,
          company: `${op.name} Media`,
          email: pub1Email,
          type: 'publisher',
          status: 'active',
          can_add_sub_publishers: true,
        },
        { onConflict: 'account_id,display_code' },
      )
      .select('*')
      .single();
    await supabase.from('users').update({ publisher_id: pub1?.id }).eq('id', pub1UserId);
    credentials.push({ role: 'publisher', account: op.displayCode, email: pub1Email, password: DEFAULT_PW });

    const pub2Email = `pub2@${op.slug}.local`;
    const pub2UserId = await ensureAuthUser(pub2Email, `${op.name} Pub 2`, 'publisher', acct.id);
    const { data: pub2 } = await supabase
      .from('publishers')
      .upsert(
        {
          account_id: acct.id,
          user_id: pub2UserId,
          public_id: `pub2_${op.slug}_${nanoid(6)}`,
          display_code: 'PUB-202',
          name: `${op.name} Publisher 2`,
          company: `${op.name} Search`,
          email: pub2Email,
          type: 'publisher',
          status: 'active',
        },
        { onConflict: 'account_id,display_code' },
      )
      .select('*')
      .single();
    await supabase.from('users').update({ publisher_id: pub2?.id }).eq('id', pub2UserId);
    credentials.push({ role: 'publisher', account: op.displayCode, email: pub2Email, password: DEFAULT_PW });

    const subEmail = `sub1@${op.slug}.local`;
    const subUserId = await ensureAuthUser(subEmail, `${op.name} SubPub`, 'sub_publisher', acct.id);
    const { data: subPub } = await supabase
      .from('publishers')
      .upsert(
        {
          account_id: acct.id,
          user_id: subUserId,
          public_id: `sub1_${op.slug}_${nanoid(6)}`,
          display_code: 'PUB-203',
          name: `${op.name} Sub-Publisher`,
          company: `${op.name} SubTraffic`,
          email: subEmail,
          type: 'sub_publisher',
          parent_publisher_id: pub1?.id ?? null,
          status: 'active',
        },
        { onConflict: 'account_id,display_code' },
      )
      .select('*')
      .single();
    await supabase.from('users').update({ publisher_id: subPub?.id }).eq('id', subUserId);
    credentials.push({ role: 'sub_publisher', account: op.displayCode, email: subEmail, password: DEFAULT_PW });

    // 1 pending publisher application per operator
    await supabase.from('publisher_applications').upsert(
      {
        account_id: acct.id,
        application_code: op.appCode,
        name: `Pending Applicant (${op.name})`,
        company: `${op.name} Prospect LLC`,
        email: `applicant@${op.slug}.local`,
        website: `https://${op.slug}-prospect.example.com`,
        traffic_sources: ['Search', 'Social'],
        estimated_monthly_clicks: '50,000 – 250,000 clicks / mo',
        status: 'pending',
      },
      { onConflict: 'application_code' },
    );

    // Seed 6 networks, 5 domains, 40 offers for primary operator TEN-101
    if (op.displayCode === 'TEN-101') {
      const netSpecs = [
        { code: 'NET-101', name: 'Everflow Direct', sw: 'Everflow', pt: 'CPA', hrsAgo: 2 },
        { code: 'NET-102', name: 'HasOffers Insurance', sw: 'HasOffers', pt: 'CPL', hrsAgo: 8 },
        { code: 'NET-103', name: 'Cake Auto Leads', sw: 'Cake', pt: 'CPA', hrsAgo: 36 },
        { code: 'NET-104', name: 'Offer18 Medicare', sw: 'Offer18', pt: 'CPL', hrsAgo: 96 },
        { code: 'NET-105', name: 'MaxBounty Finance', sw: 'Maxbounty', pt: 'CPA', hrsAgo: 1 },
        { code: 'NET-106', name: 'Custom Home Warranty', sw: 'Custom', pt: 'RevShare', hrsAgo: 12 },
      ];
      const netIds: string[] = [];
      for (const n of netSpecs) {
        const { data: netRow } = await supabase
          .from('networks')
          .upsert(
            {
              account_id: acct.id,
              display_code: n.code,
              name: n.name,
              software_type: n.sw,
              payout_type: n.pt,
              default_currency: 'USD',
              hold_days: 14,
              status: 'active',
              last_conversion_at: new Date(Date.now() - n.hrsAgo * 3600 * 1000).toISOString(),
            },
            { onConflict: 'account_id,display_code' },
          )
          .select('id')
          .single();
        if (netRow) netIds.push(netRow.id);
      }

      const domSpecs = [
        { name: `go.${op.slug}.local`, status: 'active', ssl: 'valid' },
        { name: `trk.${op.slug}.local`, status: 'active', ssl: 'valid' },
        { name: `clk.${op.slug}.local`, status: 'pending_dns', ssl: 'awaiting' },
        { name: `bad.${op.slug}.local`, status: 'failing', ssl: 'renewal_failed' },
        { name: `old.${op.slug}.local`, status: 'disabled', ssl: 'valid' },
      ];
      const domIds: string[] = [];
      for (const d of domSpecs) {
        const { data: domRow } = await supabase
          .from('domains')
          .upsert(
            {
              account_id: acct.id,
              name: d.name,
              status: d.status,
              ssl_status: d.ssl,
              dns_verified_at: d.status === 'active' ? new Date().toISOString() : null,
            },
            { onConflict: 'account_id,name' },
          )
          .select('id')
          .single();
        if (domRow) domIds.push(domRow.id);
      }

      const verticals = ['Auto Insurance', 'Health & Medicare', 'Home Warranty', 'Life Insurance', 'Debt Relief'];
      const statuses = ['active', 'active', 'active', 'paused', 'capped', 'active', 'active', 'draft'] as const;
      for (let i = 1; i <= 40; i++) {
        const code = `OFR-${1000 + i}`;
        const status = statuses[i % statuses.length]!;
        const expiresAt =
          i % 7 === 0 ? new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString() : null;
        const { data: offerRow } = await supabase
          .from('offers')
          .upsert(
            {
              account_id: acct.id,
              public_id: `ofr_${op.slug}_${i.toString().padStart(2, '0')}`,
              display_code: code,
              name: `${verticals[i % verticals.length]} Tier ${((i - 1) % 3) + 1} #${i}`,
              status,
              network_id: netIds[i % netIds.length] ?? null,
              domain_id: domIds[i % 2] ?? null,
              vertical: verticals[i % verticals.length]!,
              tags: i % 2 === 0 ? ['search', 'high-intent'] : ['social'],
              countries: ['US'],
              default_url: `https://advertiser.example.com/lp/${i}?click_id={aff_click_id}`,
              revenue_minor: 3500 + (i % 5) * 500,
              payout_minor: 2200 + (i % 5) * 300,
              currency: 'USD',
              expires_at: expiresAt,
              caps: { daily: i % 4 === 0 ? 500 : 0, weekly: 0, monthly: 0, total: 0 },
            },
            { onConflict: 'account_id,display_code' },
          )
          .select('id')
          .single();

        if (offerRow && pub1?.id) {
          await supabase.from('offer_assignments').upsert(
            {
              account_id: acct.id,
              offer_id: offerRow.id,
              publisher_id: pub1.id,
              status: 'approved',
            },
            { onConflict: 'offer_id,publisher_id' },
          );
        }
      }
    }
  }

  console.log('\nSeed complete. Local development credentials:');
  console.table(credentials);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
