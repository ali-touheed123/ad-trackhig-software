-- Additive subdomain multi-tenancy support on public.accounts
alter table public.accounts
  add column if not exists subdomain text,
  add column if not exists subdomain_enabled boolean not null default true,
  add column if not exists deleted_at timestamptz;

alter table public.accounts
  drop constraint if exists accounts_subdomain_format_chk;

alter table public.accounts
  add constraint accounts_subdomain_format_chk check (
    subdomain is null
    or (
      subdomain = lower(subdomain)
      and subdomain ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])?$'
      and subdomain not in (
        'www', 'api', 'app', 'admin', 'platform', 'mail', 'cdn',
        'track', 'assets', 'ba-assets', 'static', 'support', 'billing',
        'send', 'rsend', 'smtp', 'imap', 'pop', 'ftp'
      )
    )
  );

create unique index if not exists idx_accounts_subdomain_unique
  on public.accounts (lower(subdomain))
  where subdomain is not null and deleted_at is null;

-- Assign initial subdomain for HadiCPA (TEN-101)
update public.accounts
set subdomain = 'haider',
    subdomain_enabled = true
where display_code = 'TEN-101'
  and subdomain is null;
