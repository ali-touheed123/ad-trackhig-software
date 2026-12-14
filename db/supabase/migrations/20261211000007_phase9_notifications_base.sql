-- Phase 9/10: Notifications & Receipts
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  heading text not null,
  body text not null,
  audience jsonb not null default '{"type":"all"}'::jsonb,
  channels text[] not null default array['in_app']::text[],
  template text not null default 'announcement',
  scheduled_at timestamptz,
  sent_at timestamptz default now(),
  deliveries integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notifications_account_id on public.notifications(account_id);

create trigger trg_notifications_updated_at
  before update on public.notifications
  for each row execute function public.set_updated_at();

alter table public.notifications enable row level security;

create policy notifications_tenant_isolation on public.notifications
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());

create table if not exists public.notification_receipts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  publisher_id uuid not null references public.publishers(id) on delete cascade,
  read_at timestamptz not null default now(),
  unique (notification_id, publisher_id)
);

alter table public.notification_receipts enable row level security;

create policy notification_receipts_tenant_isolation on public.notification_receipts
  for all to authenticated
  using (account_id = public.jwt_account_id() or public.is_platform_owner())
  with check (account_id = public.jwt_account_id() or public.is_platform_owner());
