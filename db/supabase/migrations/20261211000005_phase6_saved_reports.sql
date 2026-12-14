-- Phase 6: Saved Reports & Scheduled Report Deliveries
create table if not exists public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  created_by uuid not null references public.users(id) on delete cascade,
  name text not null,
  config jsonb not null default '{}'::jsonb,
  schedule jsonb,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_saved_reports_account_id on public.saved_reports(account_id);

create trigger trg_saved_reports_updated_at
  before update on public.saved_reports
  for each row execute function public.set_updated_at();

alter table public.saved_reports enable row level security;

create policy saved_reports_tenant_isolation on public.saved_reports
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
