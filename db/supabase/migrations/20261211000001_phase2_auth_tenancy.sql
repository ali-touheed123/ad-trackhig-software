-- Phase 2: Auth, multi-tenancy, roles, sessions, publishers, applications, audit log
create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =============================================================================
-- JWT claim helpers for RLS (defence in depth)
-- =============================================================================
create or replace function public.jwt_account_id()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(
      auth.jwt() ->> 'account_id',
      auth.jwt() -> 'app_metadata' ->> 'account_id',
      ''
    ),
    ''
  )::uuid;
$$;

create or replace function public.jwt_role()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(auth.jwt() ->> 'user_role', ''),
    nullif(auth.jwt() -> 'app_metadata' ->> 'role', ''),
    ''
  );
$$;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
as $$
  select public.jwt_role() = 'platform_owner';
$$;

-- =============================================================================
-- Platform-level plans
-- =============================================================================
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price_minor integer not null default 0,
  currency text not null default 'USD',
  monthly_click_quota integer not null default 1000000,
  domain_limit integer,
  publisher_limit integer,
  ai_assistant text not null default 'none' check (ai_assistant in ('none', 'included', 'priority')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_plans_updated_at
  before update on public.plans
  for each row execute function public.set_updated_at();

alter table public.plans enable row level security;

create policy plans_read_authenticated on public.plans
  for select to authenticated
  using (true);

create policy plans_manage_platform_owner on public.plans
  for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

-- =============================================================================
-- Accounts (Operators / Tenants)
-- =============================================================================
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  display_code text not null unique,
  name text not null,
  status text not null default 'active' check (status in ('trial', 'active', 'suspended')),
  plan_id uuid references public.plans(id),
  brand_name text not null,
  logo_url text,
  accent_color text not null default '#4338CA',
  currency text not null default 'USD',
  default_timezone text not null default 'America/New_York',
  default_hold_days integer not null default 14,
  custom_login_domain text,
  two_factor_required_roles text[] not null default array[]::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_accounts_updated_at
  before update on public.accounts
  for each row execute function public.set_updated_at();

alter table public.accounts enable row level security;

create policy accounts_tenant_isolation on public.accounts
  for all to authenticated
  using (id = public.jwt_account_id() or public.is_platform_owner())
  with check (id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Users (mirrors auth.users id, owns tenancy & role)
-- =============================================================================
create table if not exists public.users (
  id uuid primary key,
  account_id uuid references public.accounts(id) on delete cascade,
  email text not null unique,
  name text not null,
  role text not null check (role in ('platform_owner', 'owner', 'manager', 'finance', 'publisher', 'sub_publisher')),
  status text not null default 'active' check (status in ('active', 'pending', 'paused', 'rejected')),
  publisher_id uuid,
  totp_enabled boolean not null default false,
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_users_account_id on public.users(account_id);

create trigger trg_users_updated_at
  before update on public.users
  for each row execute function public.set_updated_at();

alter table public.users enable row level security;

create policy users_tenant_isolation on public.users
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- 2FA One-Time Backup Codes (hashed)
-- =============================================================================
create table if not exists public.user_backup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_backup_codes_user_id on public.user_backup_codes(user_id);

alter table public.user_backup_codes enable row level security;

create policy backup_codes_tenant_isolation on public.user_backup_codes
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Active Browser Sessions
-- =============================================================================
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  ip text not null default '',
  browser text not null default 'Unknown',
  device text not null default 'Desktop',
  os text not null default 'Unknown',
  last_activity_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sessions_user_id on public.sessions(user_id);
create index if not exists idx_sessions_account_id on public.sessions(account_id);

create trigger trg_sessions_updated_at
  before update on public.sessions
  for each row execute function public.set_updated_at();

alter table public.sessions enable row level security;

create policy sessions_tenant_isolation on public.sessions
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Publishers & Sub-Publishers
-- =============================================================================
create table if not exists public.publishers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  public_id text not null unique,
  display_code text not null,
  name text not null,
  company text not null default '',
  email text not null,
  type text not null default 'publisher' check (type in ('publisher', 'sub_publisher')),
  parent_publisher_id uuid references public.publishers(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'active', 'paused')),
  can_add_sub_publishers boolean not null default false,
  tier text not null default 'standard',
  tags text[] not null default array[]::text[],
  notes text not null default '',
  default_postback_url text not null default '',
  payout_method jsonb not null default '{}'::jsonb,
  min_payout_minor integer not null default 10000,
  payout_cycle text not null default 'net15',
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, display_code)
);

create index if not exists idx_publishers_account_id on public.publishers(account_id);

create trigger trg_publishers_updated_at
  before update on public.publishers
  for each row execute function public.set_updated_at();

alter table public.publishers enable row level security;

create policy publishers_tenant_isolation on public.publishers
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Publisher Applications (Public /apply -> Operator Approve/Reject)
-- =============================================================================
create table if not exists public.publisher_applications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  application_code text not null unique,
  name text not null,
  company text not null,
  email text not null,
  website text not null default '',
  traffic_sources text[] not null default array[]::text[],
  estimated_monthly_clicks text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pub_apps_account_id on public.publisher_applications(account_id);

create trigger trg_pub_apps_updated_at
  before update on public.publisher_applications
  for each row execute function public.set_updated_at();

alter table public.publisher_applications enable row level security;

create policy pub_apps_tenant_isolation on public.publisher_applications
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Mail Outbox (Phase 2 invite/reset links logged before EmailProvider)
-- =============================================================================
create table if not exists public.mail_outbox (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts(id) on delete cascade,
  to_email text not null,
  subject text not null,
  body text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_mail_outbox_account_id on public.mail_outbox(account_id);

alter table public.mail_outbox enable row level security;

create policy mail_outbox_tenant_isolation on public.mail_outbox
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Audit Log
-- =============================================================================
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references public.accounts(id) on delete cascade,
  actor_id uuid not null,
  actor_role text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  before jsonb,
  after jsonb,
  ip text not null default '',
  at timestamptz not null default now()
);

create index if not exists idx_audit_logs_account_id on public.audit_logs(account_id);

alter table public.audit_logs enable row level security;

create policy audit_logs_tenant_isolation on public.audit_logs
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Custom Access Token Hook (injects account_id and user_role into JWT)
-- =============================================================================
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claims jsonb;
  u_record record;
begin
  claims := event -> 'claims';
  select account_id, role into u_record
  from public.users
  where id = (event ->> 'user_id')::uuid;

  if found then
    if u_record.account_id is not null then
      claims := jsonb_set(claims, '{account_id}', to_jsonb(u_record.account_id::text));
    end if;
    claims := jsonb_set(claims, '{user_role}', to_jsonb(u_record.role));
  end if;

  return jsonb_set(event, '{claims}', claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
grant select on table public.users to supabase_auth_admin;
