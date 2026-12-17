create table private.email_signup_attempts (
  bucket text primary key,
  expires_at timestamptz not null,
  attempts integer not null
);

alter table private.email_signup_attempts enable row level security;
create index email_signup_attempts_expiry_idx on private.email_signup_attempts (expires_at);

create or replace function public.allow_email_signup(p_bucket text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempts_now integer;
begin
  if p_bucket is null or p_bucket !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  delete from private.email_signup_attempts where expires_at <= now();

  insert into private.email_signup_attempts as attempts (bucket, expires_at, attempts)
  values (p_bucket, now() + interval '10 minutes', 1)
  on conflict (bucket) do update
    set attempts = attempts.attempts + 1
    where attempts.attempts < 10
  returning attempts.attempts into attempts_now;

  return attempts_now is not null;
end;
$$;

revoke all on function public.allow_email_signup(text) from public, anon, authenticated;
grant execute on function public.allow_email_signup(text) to service_role;

-- An email supplied at registration does not establish mailbox ownership.
-- Keep Supabase from merging a Google identity into an auto-confirmed account.
create function private.guard_unverified_email_identity_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.provider <> 'email' and exists (
    select 1 from auth.users u
    where u.id = new.user_id
      and u.raw_app_meta_data ->> 'tpp_email_signup_unverified' = 'true'
  ) then
    raise exception 'Sign in to this account using email and password.' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_unverified_email_identity_link() from public, anon, authenticated;
create trigger guard_unverified_email_identity_link
before insert on auth.identities
for each row execute function private.guard_unverified_email_identity_link();

-- Preserve the existing contest requirement for a genuinely confirmed address.
create or replace function private.referral_checks(p_affiliate uuid default null)
returns table (referral_id uuid, affiliate_id uuid, referred_user_id uuid, created_at timestamptz,
               confirmed boolean, net text, country text, device_id text, review text, reason text, counted boolean)
language sql stable security definer set search_path to '' as $$
  with r as (
    select r.id, r.affiliate_id, r.referred_user_id, r.created_at,
           (u.email_confirmed_at is not null
             and (u.raw_app_meta_data ->> 'tpp_email_signup_unverified') is distinct from 'true') as confirmed,
           s.net, s.country, s.device_id, s.review
    from public.affiliate_referrals r
    join auth.users u on u.id = r.referred_user_id and u.deleted_at is null
    left join public.referral_signups s on s.referred_user_id = r.referred_user_id
    where r.referred_user_id <> r.affiliate_id
      and (p_affiliate is null or r.affiliate_id = p_affiliate)
  )
  select r.id, r.affiliate_id, r.referred_user_id, r.created_at, r.confirmed, r.net, r.country, r.device_id, r.review,
         x.reason, (x.reason is null or x.reason = 'approved')
  from r
  cross join lateral (
    select case
      when r.review = 'rejected' then 'rejected'
      when r.review = 'approved' then 'approved'
      when not r.confirmed then 'unconfirmed'
      when r.net is null then 'no_network'
      when exists (select 1 from public.account_networks n where n.user_id = r.affiliate_id and n.net = r.net) then 'referrer_network'
      when r.device_id is not null
           and exists (select 1 from public.account_devices d where d.user_id = r.affiliate_id and d.device_id = r.device_id) then 'referrer_device'
      when exists (select 1 from public.referral_signups o
                   join public.affiliate_referrals oref on oref.referred_user_id = o.referred_user_id
                   where o.net = r.net and o.referred_user_id <> r.referred_user_id
                     and (oref.created_at, oref.id) < (r.created_at, r.id)
                     and oref.created_at > r.created_at - interval '30 days') then 'shared_network'
      when r.device_id is not null
           and exists (select 1 from public.referral_signups o
                       join public.affiliate_referrals oref on oref.referred_user_id = o.referred_user_id
                       where o.device_id = r.device_id and o.referred_user_id <> r.referred_user_id
                         and (oref.created_at, oref.id) < (r.created_at, r.id)) then 'shared_device'
    end as reason
  ) x
$$;
