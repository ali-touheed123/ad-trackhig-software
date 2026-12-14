-- Phase 10: Automations, IP blocklist, Integration settings

create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  trigger_type text not null check (trigger_type in ('offer_expiring', 'cap_reached', 'clicks_no_conversions', 'proxy_traffic', 'unchecked_conversion')),
  trigger_params jsonb not null default '{}'::jsonb,
  action_type text not null check (action_type in ('alert', 'pause_offer', 'use_fallback', 'block_click', 'auto_approve')),
  action_params jsonb not null default '{}'::jsonb,
  require_confirm boolean not null default false,
  status text not null default 'active' check (status in ('active', 'paused')),
  last_ran_at timestamptz,
  run_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_automation_rules_account_id on public.automation_rules(account_id);

create trigger trg_automation_rules_updated_at
  before update on public.automation_rules
  for each row execute function public.set_updated_at();

alter table public.automation_rules enable row level security;

create policy automation_rules_tenant_isolation on public.automation_rules
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Automation Runs (with pending_confirm support)
-- =============================================================================
create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  status text not null default 'completed' check (status in ('completed', 'pending_confirm', 'confirmed', 'dismissed')),
  summary text not null,
  affected_ids text[] not null default array[]::text[],
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_automation_runs_account_id on public.automation_runs(account_id);

alter table public.automation_runs enable row level security;

create policy automation_runs_tenant_isolation on public.automation_runs
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- IP Blocklist
-- =============================================================================
create table if not exists public.ip_blocklist (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  ip_or_cidr text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (account_id, ip_or_cidr)
);

alter table public.ip_blocklist enable row level security;

create policy ip_blocklist_tenant_isolation on public.ip_blocklist
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Integration Settings (Telegram bot token encrypted, etc.)
-- =============================================================================
create table if not exists public.integration_settings (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  telegram_bot_token_enc text not null default '',
  telegram_chat_id text not null default '',
  email_provider text not null default 'outbox',
  updated_at timestamptz not null default now()
);

alter table public.integration_settings enable row level security;

create policy integration_settings_tenant_isolation on public.integration_settings
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
