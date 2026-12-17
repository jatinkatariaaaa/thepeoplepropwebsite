-- Only the caller's password status is exposed. Password hashes stay in auth.
create or replace function private.can_set_first_google_password()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = (select auth.uid())
      and u.deleted_at is null
      and nullif(u.encrypted_password, '') is null
      and exists (
        select 1 from auth.identities i
        where i.user_id = u.id and i.provider = 'google'
      )
  );
$$;

revoke all on function private.can_set_first_google_password() from public, anon;
grant execute on function private.can_set_first_google_password() to authenticated;

create or replace function public.can_set_first_google_password()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.can_set_first_google_password();
$$;

revoke all on function public.can_set_first_google_password() from public, anon;
grant execute on function public.can_set_first_google_password() to authenticated;
