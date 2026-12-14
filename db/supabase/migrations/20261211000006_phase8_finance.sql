-- Phase 8: Append-only ledger enforcement, payout_batches, payout_requests, invoices, payments

alter table public.ledger_entries
  add column if not exists reason text not null default '';

create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ledger_entries is append-only; % is not allowed', tg_op;
end;
$$;

drop trigger if exists trg_ledger_no_update on public.ledger_entries;
create trigger trg_ledger_no_update
  before update or delete on public.ledger_entries
  for each row execute function public.prevent_ledger_mutation();

revoke update, delete on public.ledger_entries from anon, authenticated;

-- =============================================================================
-- Payout Batches
-- =============================================================================
create table if not exists public.payout_batches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  created_by uuid not null references public.users(id),
  status text not null default 'processing' check (status in ('processing', 'paid', 'cancelled')),
  total_minor integer not null default 0,
  currency text not null default 'USD',
  csv_content text not null default '',
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payout_batches_account_id on public.payout_batches(account_id);

create trigger trg_payout_batches_updated_at
  before update on public.payout_batches
  for each row execute function public.set_updated_at();

alter table public.payout_batches enable row level security;

create policy payout_batches_tenant_isolation on public.payout_batches
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Payout Requests
-- =============================================================================
create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'USD',
  method text not null default 'ach',
  status text not null default 'requested' check (status in ('requested', 'approved', 'paid', 'rejected')),
  batch_id uuid references public.payout_batches(id) on delete set null,
  reference text not null default '',
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payout_requests_account_id on public.payout_requests(account_id);
create index if not exists idx_payout_requests_pub_id on public.payout_requests(publisher_id);

create trigger trg_payout_requests_updated_at
  before update on public.payout_requests
  for each row execute function public.set_updated_at();

alter table public.payout_requests enable row level security;

create policy payout_requests_tenant_isolation on public.payout_requests
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Invoices (operator_to_advertiser | operator_to_owner)
-- =============================================================================
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null default 'operator_to_advertiser' check (kind in ('operator_to_owner', 'operator_to_advertiser')),
  number text not null unique,
  network_id uuid references public.networks(id) on delete set null,
  period text not null default '',
  amount_minor integer not null default 0,
  currency text not null default 'USD',
  status text not null default 'draft' check (status in ('draft', 'open', 'paid', 'overdue')),
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_invoices_account_id on public.invoices(account_id);

create trigger trg_invoices_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

alter table public.invoices enable row level security;

create policy invoices_tenant_isolation on public.invoices
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

-- =============================================================================
-- Payments (received | sent)
-- =============================================================================
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  direction text not null default 'received' check (direction in ('received', 'sent')),
  method text not null default 'ach',
  reference text not null default '',
  amount_minor integer not null default 0,
  currency text not null default 'USD',
  status text not null default 'completed',
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_payments_account_id on public.payments(account_id);

alter table public.payments enable row level security;

create policy payments_tenant_isolation on public.payments
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
