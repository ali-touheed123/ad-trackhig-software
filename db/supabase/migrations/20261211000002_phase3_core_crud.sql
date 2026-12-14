-- Phase 3: Core CRUD — postback_templates, networks, domains, offers, offer_assignments, user_preferences

-- =============================================================================
-- Postback Templates (global lookup)
-- =============================================================================
create table if not exists public.postback_templates (
  id uuid primary key default gen_random_uuid(),
  software_type text not null unique,
  url_pattern text not null,
  macro_map jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_postback_templates_updated_at
  before update on public.postback_templates
  for each row execute function public.set_updated_at();

alter table public.postback_templates enable row level security;

create policy postback_templates_read_all on public.postback_templates
  for select to authenticated
  using (true);

create policy postback_templates_manage_platform on public.postback_templates
  for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

-- Seed default postback templates
insert into public.postback_templates (software_type, url_pattern, macro_map) values
  ('Custom', 'https://{domain}/postback?c={aff_click_id}&payout={payout}&status={status}&txn={txn_id}', '{"click_id":"{aff_click_id}","payout":"{payout}","status":"{status}","txn_id":"{txn_id}"}'::jsonb),
  ('Everflow', 'https://{domain}/postback?c={sub1}&payout={payout_amount}&txn={transaction_id}', '{"click_id":"{sub1}","payout":"{payout_amount}","txn_id":"{transaction_id}"}'::jsonb),
  ('HasOffers', 'https://{domain}/postback?c={aff_sub}&payout={payout}&txn={transaction_id}', '{"click_id":"{aff_sub}","payout":"{payout}","txn_id":"{transaction_id}"}'::jsonb),
  ('Cake', 'https://{domain}/postback?c=#s2#&payout=#price#&txn=#reqid#', '{"click_id":"#s2#","payout":"#price#","txn_id":"#reqid#"}'::jsonb),
  ('Offer18', 'https://{domain}/postback?c={aff_click_id}&payout={payout}&txn={tid}', '{"click_id":"{aff_click_id}","payout":"{payout}","txn_id":"{tid}"}'::jsonb),
  ('Trackmin', 'https://{domain}/postback?c={click_id}&payout={sum}&txn={action_id}', '{"click_id":"{click_id}","payout":"{sum}","txn_id":"{action_id}"}'::jsonb),
  ('Maxbounty', 'https://{domain}/postback?c=#S2#&payout=#RATE#&txn=#OFFERID#', '{"click_id":"#S2#","payout":"#RATE#","txn_id":"#OFFERID#"}'::jsonb),
  ('Peerfly', 'https://{domain}/postback?c=%subid1%&payout=%commission%&txn=%id%', '{"click_id":"%subid1%","payout":"%commission%","txn_id":"%id%"}'::jsonb),
  ('HitPath', 'https://{domain}/postback?c=xxc1xx&payout=xxamountxx&txn=xxtransidxx', '{"click_id":"xxc1xx","payout":"xxamountxx","txn_id":"xxtransidxx"}'::jsonb)
on conflict (software_type) do nothing;

-- =============================================================================
-- Networks (Upstream Advertisers)
-- =============================================================================
create table if not exists public.networks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  display_code text not null,
  name text not null,
  software_type text not null default 'Custom',
  allow_duplicate_conversions boolean not null default false,
  payout_type text not null default 'CPA' check (payout_type in ('CPA', 'CPL', 'RevShare')),
  default_currency text not null default 'USD',
  hold_days integer not null default 14,
  status text not null default 'active' check (status in ('active', 'paused')),
  last_conversion_at timestamptz,
  postback_template_id uuid references public.postback_templates(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, display_code)
);

create index if not exists idx_networks_account_id on public.networks(account_id);

create trigger trg_networks_updated_at
  before update on public.networks
  for each row execute function public.set_updated_at();

alter table public.networks enable row level security;

create policy networks_tenant_isolation on public.networks
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Domains (Tracking Hosts)
-- =============================================================================
create table if not exists public.domains (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null,
  status text not null default 'pending_dns' check (status in ('active', 'pending_dns', 'failing', 'disabled')),
  dns_verified_at timestamptz,
  ssl_status text not null default 'awaiting' check (ssl_status in ('valid', 'awaiting', 'renewal_failed')),
  expires_at timestamptz,
  last_check_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, name)
);

create index if not exists idx_domains_account_id on public.domains(account_id);

create trigger trg_domains_updated_at
  before update on public.domains
  for each row execute function public.set_updated_at();

alter table public.domains enable row level security;

create policy domains_tenant_isolation on public.domains
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Offers
-- =============================================================================
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  public_id text not null unique,
  display_code text not null,
  name text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'expired', 'capped', 'archived', 'draft')),
  network_id uuid references public.networks(id) on delete set null,
  domain_id uuid references public.domains(id) on delete set null,
  tags text[] not null default array[]::text[],
  vertical text not null default 'Insurance',
  countries text[] not null default array['US']::text[],
  states text[] not null default array[]::text[],
  devices text[] not null default array['pc', 'android', 'ios', 'tablet']::text[],
  os text[] not null default array[]::text[],
  browsers text[] not null default array[]::text[],
  default_url text not null,
  device_urls jsonb not null default '{}'::jsonb,
  override_per_device boolean not null default false,
  landing_pages jsonb not null default '[]'::jsonb,
  revenue_minor integer not null default 0,
  payout_minor integer not null default 0,
  per_country_payouts jsonb not null default '[]'::jsonb,
  currency text not null default 'USD',
  timezone text not null default 'America/New_York',
  days text[] not null default array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']::text[],
  expires_at timestamptz,
  filters jsonb not null default '{"proxyCheck":true,"httpsOnly":false,"allowSnapchatBrowser":false,"uniqueClick":false}'::jsonb,
  referrer text not null default 'direct' check (referrer in ('direct', 'facebook', 'google', 'youtube')),
  caps jsonb not null default '{"daily":0,"weekly":0,"monthly":0,"total":0}'::jsonb,
  fallback_url text not null default '',
  access_mode text not null default 'open' check (access_mode in ('open', 'approval_required')),
  description text not null default '',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, display_code)
);

create index if not exists idx_offers_account_id on public.offers(account_id);
create index if not exists idx_offers_status on public.offers(account_id, status);
create index if not exists idx_offers_network_id on public.offers(network_id);
create index if not exists idx_offers_domain_id on public.offers(domain_id);

create trigger trg_offers_updated_at
  before update on public.offers
  for each row execute function public.set_updated_at();

alter table public.offers enable row level security;

create policy offers_tenant_isolation on public.offers
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Offer Assignments (Publisher <-> Offer)
-- =============================================================================
create table if not exists public.offer_assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  offer_id uuid not null references public.offers(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  status text not null default 'approved' check (status in ('approved', 'requested', 'rejected')),
  payout_override_minor integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (offer_id, publisher_id)
);

create index if not exists idx_offer_assignments_account_id on public.offer_assignments(account_id);

create trigger trg_offer_assignments_updated_at
  before update on public.offer_assignments
  for each row execute function public.set_updated_at();

alter table public.offer_assignments enable row level security;

create policy offer_assignments_tenant_isolation on public.offer_assignments
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- User Preferences (column chooser persistence)
-- =============================================================================
create table if not exists public.user_preferences (
  user_id uuid primary key references public.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete cascade,
  offers_columns text[] not null default array[]::text[],
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

create policy user_preferences_tenant_isolation on public.user_preferences
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
