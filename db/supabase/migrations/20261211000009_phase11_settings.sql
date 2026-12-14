-- Phase 11: Settings, Webhooks, API Keys, IP Allowlist, Brand & Security Settings

alter table public.accounts
  add column if not exists login_alerts_enabled boolean not null default true,
  add column if not exists session_timeout_minutes integer not null default 1440,
  add column if not exists default_language text not null default 'en' check (default_language in ('en', 'ur'));

-- Webhooks
create table if not exists public.webhooks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  url text not null,
  events text[] not null default array[]::text[],
  secret text not null,
  status text not null default 'active' check (status in ('active', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_webhooks_account on public.webhooks(account_id);

create trigger trg_webhooks_updated_at
  before update on public.webhooks
  for each row execute function public.set_updated_at();

alter table public.webhooks enable row level security;

create policy webhooks_tenant_isolation on public.webhooks
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- Webhook deliveries
create table if not exists public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  webhook_id uuid not null references public.webhooks(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null check (status in ('delivered', 'failed')),
  http_status integer,
  response_body text,
  attempts integer not null default 1,
  created_at timestamptz not null default now()
);

create index if not exists idx_webhook_deliveries_webhook on public.webhook_deliveries(webhook_id, created_at desc);

alter table public.webhook_deliveries enable row level security;

create policy webhook_deliveries_tenant_isolation on public.webhook_deliveries
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- API Keys (Bearer auth for /api/v1)
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  created_by uuid references public.users(id) on delete set null,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array[]::text[],
  rate_limit_per_min integer not null default 60,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_keys_account on public.api_keys(account_id);
create index if not exists idx_api_keys_hash on public.api_keys(key_hash);

alter table public.api_keys enable row level security;

create policy api_keys_tenant_isolation on public.api_keys
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- Operator Panel IP Allowlist
create table if not exists public.ip_allowlist (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  cidr text not null,
  label text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (account_id, cidr)
);

create index if not exists idx_ip_allowlist_account on public.ip_allowlist(account_id);

alter table public.ip_allowlist enable row level security;

create policy ip_allowlist_tenant_isolation on public.ip_allowlist
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- Ensure brand-logos storage bucket exists (public read for rendered brand logo)
insert into storage.buckets (id, name, public)
values ('brand-logos', 'brand-logos', true)
on conflict (id) do nothing;
