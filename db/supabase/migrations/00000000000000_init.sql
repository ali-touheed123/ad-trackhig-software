-- Base extensions for Brand Analytics control plane
create extension if not exists "pgcrypto";

-- Shared updated_at trigger function for tenant tables
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
