-- Part 2 (Afflooper Parity): Offer UTM referral_params

alter table public.offers
  add column if not exists referral_params jsonb not null default '{}'::jsonb;
