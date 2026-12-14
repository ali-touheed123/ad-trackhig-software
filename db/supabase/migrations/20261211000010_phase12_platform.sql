-- Phase 12: Platform Owner (Operators, Plans, Quota Enforcement, Platform Invoices & Payments)

alter table public.accounts
  add column if not exists suspended_reason text,
  add column if not exists suspended_at timestamptz;

alter table public.plans
  add column if not exists quota_behavior text not null default 'warn' check (quota_behavior in ('warn', 'stop')),
  add column if not exists is_active boolean not null default true;

create table if not exists public.platform_settings (
  id integer primary key default 1 check (id = 1),
  overdue_grace_days integer not null default 7,
  auto_suspend_overdue boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id, overdue_grace_days, auto_suspend_overdue)
values (1, 7, false)
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

create policy platform_settings_owner_only on public.platform_settings
  for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

create table if not exists public.platform_invoices (
  id uuid primary key default gen_random_uuid(),
  display_code text not null unique,
  account_id uuid not null references public.accounts(id) on delete cascade,
  plan_id uuid references public.plans(id) on delete set null,
  period_start date not null,
  period_end date not null,
  amount_minor integer not null default 0,
  currency text not null default 'USD',
  status text not null default 'open' check (status in ('draft', 'open', 'paid', 'overdue')),
  due_at timestamptz not null,
  paid_at timestamptz,
  payment_method text,
  payment_reference text,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, period_start)
);

create index if not exists idx_platform_invoices_account on public.platform_invoices(account_id);
create index if not exists idx_platform_invoices_status on public.platform_invoices(status);

create trigger trg_platform_invoices_updated_at
  before update on public.platform_invoices
  for each row execute function public.set_updated_at();

alter table public.platform_invoices enable row level security;

create policy platform_invoices_select on public.platform_invoices
  for select to authenticated
  using (public.is_platform_owner() or account_id = public.jwt_account_id());

create policy platform_invoices_manage_owner on public.platform_invoices
  for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

create table if not exists public.platform_payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  invoice_id uuid references public.platform_invoices(id) on delete set null,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'USD',
  method text not null default 'bank_transfer' check (method in ('bank_transfer', 'stripe', 'manual')),
  reference text,
  notes text,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_platform_payments_account on public.platform_payments(account_id);

alter table public.platform_payments enable row level security;

create policy platform_payments_owner_only on public.platform_payments
  for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());
