-- Hadicpa Network Landing Page tables in Supabase (shifted from Firebase Firestore)
-- Prefixed with landing_ so they never collide with Brand Analytics core tables.

-- =============================================================================
-- 1. Admins directory
-- =============================================================================
create table if not exists public.landing_admins (
  uid uuid primary key,
  email text not null unique,
  display_name text not null default '',
  role text not null default 'manager' check (role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_landing_admins_updated_at
  before update on public.landing_admins
  for each row execute function public.set_updated_at();

create or replace function public.is_landing_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'alitouheed.2005@gmail.com',
      'haiderhai@hadicpanetwork.com'
    )
    or exists (
      select 1 from public.landing_admins a where a.uid = auth.uid()
    )
  );
$$;

alter table public.landing_admins enable row level security;

create policy landing_admins_manage on public.landing_admins
  for all to authenticated
  using (public.is_landing_admin())
  with check (public.is_landing_admin());

-- =============================================================================
-- 2. Leads (publicly creatable from contact/quote/call/newsletter forms)
-- =============================================================================
create table if not exists public.landing_leads (
  id text primary key,
  type text not null check (type in ('quote', 'call', 'newsletter')),
  name text not null default '',
  email text not null,
  phone text not null default '',
  company text not null default '',
  website text not null default '',
  services text[] not null default array[]::text[],
  preferred_day text not null default '',
  preferred_slot text not null default '',
  timezone text not null default 'America/Denver',
  budget text not null default '',
  region text not null default 'Global',
  country text not null default '',
  country_code text not null default '',
  lat double precision,
  lng double precision,
  notes text not null default '',
  internal_notes text not null default '',
  source_page text not null default '/',
  context text not null default '',
  status text not null default 'new' check (status in ('new', 'qualified', 'proposal_sent', 'booked', 'won', 'archived')),
  estimated_value integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_landing_leads_created_at on public.landing_leads(created_at desc);
create index if not exists idx_landing_leads_status on public.landing_leads(status);

create trigger trg_landing_leads_updated_at
  before update on public.landing_leads
  for each row execute function public.set_updated_at();

alter table public.landing_leads enable row level security;

-- Public intake: anyone (anon or authenticated) can submit a lead
create policy landing_leads_public_insert on public.landing_leads
  for insert to anon, authenticated
  with check (length(trim(email)) >= 5);

-- Admin only: read, update, delete
create policy landing_leads_admin_select on public.landing_leads
  for select to authenticated
  using (public.is_landing_admin());

create policy landing_leads_admin_update on public.landing_leads
  for update to authenticated
  using (public.is_landing_admin())
  with check (public.is_landing_admin());

create policy landing_leads_admin_delete on public.landing_leads
  for delete to authenticated
  using (public.is_landing_admin());

-- =============================================================================
-- 3. Agency Client Campaigns (admin only)
-- =============================================================================
create table if not exists public.landing_campaigns (
  id text primary key,
  client_name text not null,
  contact_email text not null default '',
  channel text not null default 'Full-Funnel Digital',
  region text not null default 'North America',
  country text not null default '',
  country_code text not null default '',
  lat double precision,
  lng double precision,
  progress integer not null default 0 check (progress >= 0 and progress <= 100),
  deliverables_completed integer not null default 0,
  deliverables_total integer not null default 1,
  ad_spend_billing text not null default 'Direct Client Billing Verified',
  monthly_retainer integer not null default 0,
  owner_name text not null default 'Haider Ali',
  status text not null default 'onboarding' check (status in ('onboarding', 'active', 'paused', 'completed')),
  next_milestone text not null default '',
  due_date text not null default '',
  lead_id text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_landing_campaigns_created_at on public.landing_campaigns(created_at desc);

create trigger trg_landing_campaigns_updated_at
  before update on public.landing_campaigns
  for each row execute function public.set_updated_at();

alter table public.landing_campaigns enable row level security;

create policy landing_campaigns_admin_all on public.landing_campaigns
  for all to authenticated
  using (public.is_landing_admin())
  with check (public.is_landing_admin());

-- =============================================================================
-- 4. Workspace Settings (single row id = 'workspace')
-- =============================================================================
create table if not exists public.landing_settings (
  id text primary key,
  teams_invite_url text not null default '',
  default_timezone text not null default 'America/Denver',
  blocked_slots text[] not null default array[]::text[],
  updated_at timestamptz not null default now()
);

create trigger trg_landing_settings_updated_at
  before update on public.landing_settings
  for each row execute function public.set_updated_at();

alter table public.landing_settings enable row level security;

create policy landing_settings_admin_all on public.landing_settings
  for all to authenticated
  using (public.is_landing_admin())
  with check (public.is_landing_admin());

insert into public.landing_settings (id, default_timezone, blocked_slots)
values ('workspace', 'America/Denver', array[]::text[])
on conflict (id) do nothing;
