-- Phase 5: Append-only publisher ledger
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  type text not null check (type in ('conversion_payout', 'adjustment', 'payout', 'reversal')),
  amount_minor integer not null,
  currency text not null default 'USD',
  ref_type text not null,
  ref_id uuid not null,
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_account_pub on public.ledger_entries(account_id, publisher_id);
create unique index if not exists uniq_ledger_ref on public.ledger_entries(account_id, type, ref_type, ref_id);

alter table public.ledger_entries enable row level security;

create policy ledger_tenant_isolation on public.ledger_entries
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
