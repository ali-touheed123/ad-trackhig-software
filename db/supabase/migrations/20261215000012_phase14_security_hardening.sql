-- Phase 14: Harden function search_path & revoke SECURITY DEFINER RPCs from anon/authenticated

alter function public.set_updated_at() set search_path = '';
alter function public.jwt_account_id() set search_path = '';
alter function public.jwt_role() set search_path = '';
alter function public.is_platform_owner() set search_path = '';
alter function public.prevent_ledger_mutation() set search_path = '';

revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rls_auto_enable'
  ) then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;
