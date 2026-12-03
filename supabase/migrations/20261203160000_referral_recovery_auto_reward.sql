-- Referrals lost to the Google callback break, and the contest reward without a Claim click.
--
-- 1. From 2026-12-02 19:00 UTC until the fix on 2026-12-03, the Google button asked Supabase to return to
--    "/auth/callback?next=%2Fdashboard". That address is not on the auth redirect allow-list (the listed one
--    is "?next=/dashboard"), so Supabase sent every Google sign-in to the bare site URL instead and
--    /auth/callback never ran: no referral was recorded and no sign-up signal either. Those friends'
--    browsers still hold the link cookie (nothing consumed it), and the website now records it on their
--    next visit. attribute_referral accepts accounts made in that window even though they are older than
--    an hour; every other check stays.
-- 2. record_account_signal stores the sign-up network for a referral recorded in the last day as well,
--    so a referral recorded late gets its contest checks like any other.
-- 3. settle_referral_reward: the reward is granted the moment the target is reached, without the trader
--    pressing Claim. The website calls it when a friend signs up (for the referrer), on every dashboard
--    visit and on the Contest page, and creates the trading account it returns; a cron sweep every five
--    minutes grants any reward the website has not.

create or replace function public.attribute_referral(p_user uuid, p_referrer uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  joined timestamptz;
begin
  if p_user is null or p_referrer is null or p_user = p_referrer then
    return false;
  end if;

  select u.created_at into joined from auth.users u where u.id = p_user for no key update;
  -- only brand-new accounts: an existing user can't be claimed by opening someone's link. Accounts made
  -- while Google sign-ups skipped /auth/callback (2026-12-02 19:00 UTC to the 2026-12-03 fix) are
  -- recorded on their next visit instead.
  if not found
     or (joined < now() - interval '1 hour'
         and not (joined >= timestamptz '2026-12-02 18:55:00+00' and joined < timestamptz '2026-12-04 06:00:00+00')) then
    return false;
  end if;

  if not exists (select 1 from public.affiliates a where a.user_id = p_referrer)
     or exists (select 1 from public.partner_attributions pa where pa.user_id = p_user)
     or exists (select 1 from public.purchases p where p.user_id = p_user and coalesce(p.price_amount, 0) > 0
                and p.payment_status in ('paid', 'completed', 'refunded')) then
    return false;
  end if;

  insert into public.affiliate_referrals (affiliate_id, referred_user_id)
  values (p_referrer, p_user) on conflict (referred_user_id) do nothing;
  if not found then
    return false;
  end if;

  update public.affiliates set total_referrals = coalesce(total_referrals, 0) + 1 where user_id = p_referrer;
  return true;
end $function$;

create or replace function public.record_account_signal(p_user uuid, p_net text, p_ip text default null::text,
                                                        p_country text default null::text, p_device text default null::text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  joined timestamptz;
  v_net text := case when p_net ~ '^v[46]:[0-9a-f.]{4,40}$' then p_net end;
  v_device text := case when p_device ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_device end;
  v_country text := case when p_country ~ '^[A-Za-z]{2}$' then upper(p_country) end;
begin
  if p_user is null then return; end if;

  if v_net is not null then
    insert into public.account_networks as n (user_id, net, ip, country)
    values (p_user, v_net, left(p_ip, 64), v_country)
    on conflict (user_id, net) do update
      set last_seen = now(), hits = n.hits + 1,
          ip = coalesce(excluded.ip, n.ip), country = coalesce(excluded.country, n.country);
  end if;
  if v_device is not null then
    insert into public.account_devices as d (user_id, device_id) values (p_user, v_device)
    on conflict (user_id, device_id) do update set last_seen = now();
  end if;

  -- The first time the server sees a referred account, minutes after it signed up (or right after a
  -- late referral was recorded), is where it signed up from. Later sightings never move it.
  select u.created_at into joined from auth.users u where u.id = p_user;
  if joined is not null
     and exists (select 1 from public.affiliate_referrals r where r.referred_user_id = p_user
                 and (joined > now() - interval '1 day' or r.created_at > now() - interval '1 day')) then
    insert into public.referral_signups as s (referred_user_id, net, ip, country, device_id, source)
    values (p_user, v_net, left(p_ip, 64), v_country, v_device, 'app')
    on conflict (referred_user_id) do update
      set net = coalesce(s.net, excluded.net), ip = coalesce(s.ip, excluded.ip),
          country = coalesce(s.country, excluded.country), device_id = coalesce(s.device_id, excluded.device_id);
  end if;
end $function$;

-- the reward lookups below run on every dashboard visit
create index if not exists purchases_user_method_idx on public.purchases (user_id, payment_method);

/**
 * The trader's contest reward, settled: returns the reward purchase whose trading account still has to be
 * created (granting it first when the target is reached and nothing was claimed yet), or null when there
 * is nothing to do. granted = true when this call gave the reward.
 */
create or replace function public.settle_referral_reward(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  terms record;
  reward record;
  result jsonb;
  granted boolean := false;
begin
  if p_user is null then
    return null;
  end if;

  select p.id, p.user_id, p.email, p.program_key, p.account_size into reward
  from public.purchases p
  where p.user_id = p_user and p.payment_method = 'referral_reward' and p.payment_status = 'paid'
  order by p.created_at desc
  limit 1;

  if not found then
    select * into terms from private.referral_terms();
    if (select count(*) from public.affiliate_referrals r where r.affiliate_id = p_user) < terms.target then
      return null;
    end if;
    if exists (select 1 from public.contest_entries e
               where e.user_id = p_user and (e.claimed or e.claim_status = 'rejected')) then
      return null;
    end if;

    -- counts only sign-ups that pass the checks; holds instead when the admin reviews every claim
    result := public.claim_referral_reward(p_user);
    if not coalesce((result ->> 'ok')::boolean, false) then
      return null;
    end if;
    granted := true;

    insert into public.user_notifications (user_id, type, title, body, link)
    values (p_user, 'contest_reward', 'You reached ' || terms.target || ' sign-ups',
            'Your free $' || to_char(terms.size, 'FM999,999,999') || ' ' || terms.program
              || ' account is unlocked and is being set up now.',
            '/dashboard/contest');

    select p.id, p.user_id, p.email, p.program_key, p.account_size into reward
    from public.purchases p where p.id = (result ->> 'purchaseId')::uuid;
  elsif exists (select 1 from public.trading_accounts t where t.purchase_id = reward.id) then
    return null;
  end if;

  return jsonb_build_object('id', reward.id, 'user_id', reward.user_id, 'email', reward.email,
                            'program_key', reward.program_key, 'account_size', reward.account_size,
                            'granted', granted);
end $function$;

revoke all on function public.settle_referral_reward(uuid) from public, anon, authenticated;
grant execute on function public.settle_referral_reward(uuid) to service_role;

/** Grants every reward that is due and not given yet. Its trading account follows on the trader's next visit. */
create or replace function private.sweep_referral_rewards()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid;
  given integer := 0;
  result jsonb;
begin
  for uid in
    select c.affiliate_id
    from (select r.affiliate_id from public.affiliate_referrals r group by r.affiliate_id
          having count(*) >= (select t.target from private.referral_terms() t)) c
    left join public.contest_entries e on e.user_id = c.affiliate_id
    where not coalesce(e.claimed, false) and coalesce(e.claim_status, '') <> 'rejected'
  loop
    begin
      result := public.settle_referral_reward(uid);
      if coalesce((result ->> 'granted')::boolean, false) then
        given := given + 1;
      end if;
    exception when others then
      raise warning 'referral reward sweep failed for %: %', uid, sqlerrm;
    end;
  end loop;
  return given;
end $function$;

revoke all on function private.sweep_referral_rewards() from public;

select cron.unschedule(jobid) from cron.job where jobname = 'tpp-referral-rewards';
select cron.schedule('tpp-referral-rewards', '*/5 * * * *', 'select private.sweep_referral_rewards()');
