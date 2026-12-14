-- Phase 13: Performance Indexes for Postgres

create index if not exists idx_conversions_account_status_at
  on public.conversions(account_id, status, at desc);

create index if not exists idx_conversions_publisher_status
  on public.conversions(publisher_id, status);

create index if not exists idx_conversions_forwarded_gin
  on public.conversions using gin (forwarded_to_publisher);

create index if not exists idx_ledger_entries_publisher_type
  on public.ledger_entries(publisher_id, type);

create index if not exists idx_ledger_entries_account_type_at
  on public.ledger_entries(account_id, type, at);

create index if not exists idx_payments_account_dir_at
  on public.payments(account_id, direction, at);

create index if not exists idx_offers_account_status_exp
  on public.offers(account_id, status, expires_at);

create index if not exists idx_offers_countries_gin
  on public.offers using gin (countries);

create index if not exists idx_offers_tags_gin
  on public.offers using gin (tags);
