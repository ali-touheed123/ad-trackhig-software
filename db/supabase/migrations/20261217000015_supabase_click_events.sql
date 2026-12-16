-- Phase 15: Move click_events storage to Supabase Postgres (ClickHouse optional/disabled)

create table if not exists public.click_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  click_id text not null,
  offer_id uuid not null references public.offers(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  sub_publisher_id text not null default '',
  network_id text not null default '',
  domain_id text not null default '',
  at timestamptz not null default now(),
  ip text not null default '',
  country text not null default 'US',
  state text not null default '',
  device text not null default 'pc',
  os text not null default '',
  browser text not null default '',
  referrer text not null default '',
  sub1 text not null default '',
  sub2 text not null default '',
  sub3 text not null default '',
  sub4 text not null default '',
  sub5 text not null default '',
  fraud_score real not null default 0,
  fraud_reasons text[] not null default array[]::text[],
  status text not null default 'valid' check (status in ('valid', 'blocked', 'converted')),
  destination_host text not null default '',
  created_at timestamptz not null default now(),
  unique (account_id, click_id)
);

create index if not exists idx_click_events_account_at on public.click_events(account_id, at desc);
create index if not exists idx_click_events_click_id on public.click_events(click_id);
create index if not exists idx_click_events_offer_at on public.click_events(account_id, offer_id, at desc);
create index if not exists idx_click_events_publisher_at on public.click_events(account_id, publisher_id, at desc);

alter table public.click_events enable row level security;

create policy click_events_tenant_isolation on public.click_events
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
