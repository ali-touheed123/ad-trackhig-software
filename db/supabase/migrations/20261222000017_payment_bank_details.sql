-- Additive bank transfer & TID columns for Afflooper /admin/payment parity
alter table public.payout_requests
  add column if not exists tid text not null default '',
  add column if not exists sender_bank_name text not null default '',
  add column if not exists receiver_bank_name text not null default '',
  add column if not exists sender_account_no text not null default '',
  add column if not exists receiver_account_no text not null default '';

alter table public.payments
  add column if not exists tid text not null default '',
  add column if not exists sender_bank_name text not null default '',
  add column if not exists receiver_bank_name text not null default '',
  add column if not exists sender_account_no text not null default '',
  add column if not exists receiver_account_no text not null default '';
