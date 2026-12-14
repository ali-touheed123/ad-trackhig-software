-- Phase 4: Conversions, Fraud Rules, Referrer Exclusions

create table if not exists public.conversions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  click_id text not null,
  offer_id uuid not null references public.offers(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  sub_publisher_id uuid references public.publishers(id) on delete set null,
  network_id uuid references public.networks(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'reversed')),
  reason_code text not null default '',
  revenue_minor integer not null default 0,
  payout_minor integer not null default 0,
  currency text not null default 'USD',
  txn_id text not null default '',
  ip text not null default '',
  device text not null default 'pc',
  state text not null default '',
  ctit_seconds integer not null default 0,
  fraud_score real not null default 0,
  fraud_reasons text[] not null default array[]::text[],
  allow_duplicate boolean not null default false,
  hold_until timestamptz,
  reviewed_by uuid references public.users(id),
  reviewed_at timestamptz,
  forwarded_to_publisher jsonb not null default '{}'::jsonb,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversions_account_id on public.conversions(account_id);
create index if not exists idx_conversions_click_id on public.conversions(account_id, click_id);

-- Enforce single conversion per click_id when network does not allow duplicates
create unique index if not exists uniq_conversions_no_dup
  on public.conversions(account_id, click_id)
  where allow_duplicate = false;

create trigger trg_conversions_updated_at
  before update on public.conversions
  for each row execute function public.set_updated_at();

alter table public.conversions enable row level security;

create policy conversions_tenant_isolation on public.conversions
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Fraud Rules & Allow/Block lists
-- =============================================================================
create table if not exists public.fraud_rules (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  rule_type text not null check (rule_type in ('proxy', 'datacenter_ip', 'bot_ua', 'click_flood', 'geo_mismatch', 'duplicate_ip', 'short_ctit')),
  enabled boolean not null default true,
  weight real not null default 0.25,
  action text not null default 'flag' check (action in ('flag', 'hold', 'block')),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, rule_type)
);

alter table public.fraud_rules enable row level security;

create policy fraud_rules_tenant_isolation on public.fraud_rules
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Referrer Exclusions (publishers allowed direct redirect)
-- =============================================================================
create table if not exists public.referrer_exclusions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (account_id, publisher_id)
);

alter table public.referrer_exclusions enable row level security;

create policy referrer_exclusions_tenant_isolation on public.referrer_exclusions
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
