-- Rollback of supabase/migrations/20261207210000_contest_free_access.sql: back to 20 sign-ups and a free $10K
-- 3-Step, granted without a Claim click by settle_referral_reward() and the five-minute sweep.
--
-- The function bodies below are the ones that were live before the migration (each checked against the live
-- database by md5 of its source on 2026-12-07).
--
-- Kept on purpose:
--   * public.contest_claims: it records the Access round and the reward orders it made. Drop it by hand only if
--     that round is abandoned.
--   * reward purchases and their trading accounts: Access rewards already taken stay with their traders.
-- After this rollback the old functions read contest_entries only, so a trader who took an Access reward can still
-- receive the 3-Step at 20 sign-ups.

insert into public.admin_settings (key, value, category) values
  ('referral_reward_target', to_jsonb(20), 'trading'),
  ('referral_reward_program', to_jsonb('3-step'::text), 'trading'),
  ('referral_reward_size', to_jsonb(10000), 'trading')
on conflict (key) do update set value = excluded.value, updated_at = now();
delete from public.admin_settings where key = 'referral_reward_round';

-- private.referral_terms: as in 20261125000000_unified_referral_link.sql
create or replace function private.referral_terms(out target integer, out program text, out size numeric)
language sql stable security definer set search_path to '' as $$
  select
    coalesce((select (s.value #>> '{}')::integer from public.admin_settings s
              where s.key = 'referral_reward_target' and (s.value #>> '{}') ~ '^[0-9]{1,6}$'), 20),
    coalesce((select nullif(trim(s.value #>> '{}'), '') from public.admin_settings s
              where s.key = 'referral_reward_program'), '3-step'),
    coalesce((select (s.value #>> '{}')::numeric from public.admin_settings s
              where s.key = 'referral_reward_size' and (s.value #>> '{}') ~ '^[0-9]{1,9}([.][0-9]+)?$'), 10000)
$$;

-- public.claim_referral_reward: as in 20261202183833_contest_auto_grant.sql
create or replace function public.claim_referral_reward(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  terms record;
  counted integer;
  flagged integer;
  mode text;
  entry public.contest_entries%rowtype;
  code text;
begin
  if p_user is null then
    raise exception 'User required' using errcode = '22023';
  end if;

  -- one claim at a time per user
  perform 1 from auth.users u where u.id = p_user and u.deleted_at is null for no key update;
  if not found then
    raise exception 'User does not exist' using errcode = '23503';
  end if;

  select * into terms from private.referral_terms();
  select count(*) filter (where c.counted), count(*) filter (where not c.counted and c.reason <> 'unconfirmed')
  into counted, flagged
  from private.referral_checks(p_user) c;

  select * into entry from public.contest_entries where user_id = p_user for update;
  if found and entry.claimed then
    return jsonb_build_object('ok', false, 'reason', 'already_claimed', 'verified', counted, 'target', terms.target);
  end if;
  if found and entry.claim_status = 'rejected' then
    return jsonb_build_object('ok', false, 'reason', 'rejected', 'note', entry.review_note, 'verified', counted, 'target', terms.target);
  end if;
  if counted < terms.target then
    if found and entry.claim_status = 'held' then
      return jsonb_build_object('ok', false, 'reason', 'held', 'verified', counted, 'target', terms.target);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'not_enough', 'verified', counted, 'target', terms.target);
  end if;

  select coalesce(nullif(trim(s.value #>> '{}'), ''), 'auto') into mode
  from public.admin_settings s where s.key = 'referral_claim_review';

  if coalesce(mode, 'auto') = 'always' then
    if found and entry.claim_status = 'held' then
      return jsonb_build_object('ok', false, 'reason', 'held', 'verified', counted, 'target', terms.target);
    end if;
    select a.referral_code into code from public.affiliates a where a.user_id = p_user;
    insert into public.contest_entries as e (user_id, referral_code, referral_count, target, claimed, claim_status, claim_requested_at)
    values (p_user, code, counted, terms.target, false, 'held', now())
    on conflict (user_id) do update
      set claim_status = 'held', claim_requested_at = now(), referral_count = excluded.referral_count, target = excluded.target;

    insert into public.admin_notifications (type, severity, title, message, entity_type, entity_id, user_id)
    values ('fraud_alert', 'warning', 'Contest claim waiting for review',
            counted || ' sign-ups count, ' || flagged || ' failed the checks', 'contest_claim', p_user::text, p_user);

    return jsonb_build_object('ok', false, 'reason', 'held', 'verified', counted, 'target', terms.target);
  end if;

  -- a claim held under the old rule is granted the moment the trader asks again
  return private.grant_referral_reward(p_user, counted, null);
end $function$;

-- public.review_referral_claim: as in 20261126191933_referral_signup_checks.sql
create or replace function public.review_referral_claim(p_user uuid, p_admin uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  entry public.contest_entries%rowtype;
  counted integer;
begin
  if p_decision not in ('approve', 'reject', 'reset') then
    raise exception 'Decision must be approve, reject or reset' using errcode = '22023';
  end if;
  perform 1 from auth.users u where u.id = p_user for no key update;
  select * into entry from public.contest_entries where user_id = p_user for update;
  if found and entry.claimed then
    return jsonb_build_object('ok', false, 'reason', 'already_claimed');
  end if;

  if p_decision = 'approve' then
    select count(*) filter (where c.counted) into counted from private.referral_checks(p_user) c;
    return private.grant_referral_reward(p_user, counted, p_admin);
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_claim');
  end if;
  update public.contest_entries
     set claim_status = case when p_decision = 'reject' then 'rejected' end,
         review_note = case when p_decision = 'reject' then nullif(trim(p_note), '') end,
         reviewed_by = p_admin, reviewed_at = now()
   where id = entry.id;
  return jsonb_build_object('ok', true);
end $$;

-- public.settle_referral_reward: as in 20261203160000_referral_recovery_auto_reward.sql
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

-- private.sweep_referral_rewards: as in 20261203160000_referral_recovery_auto_reward.sql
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

-- public.referral_summary: as in 20261126191933_referral_signup_checks.sql
create or replace function public.referral_summary(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  me public.affiliates%rowtype;
  terms record;
  entry public.contest_entries%rowtype;
  default_pct numeric;
  reward_purchase uuid;
  reward_account uuid;
  summary jsonb;
begin
  if p_user is null or (auth.uid() is not null and auth.uid() <> p_user) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  select * into me from public.affiliates where user_id = p_user;
  if not found then
    return null;
  end if;

  select * into terms from private.referral_terms();
  select * into entry from public.contest_entries where user_id = p_user;

  select case when trim(s.value #>> '{}') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$' then (s.value #>> '{}')::numeric end
  into default_pct from public.admin_settings s where s.key = 'affiliate_commission_pct';

  select p.id, t.id into reward_purchase, reward_account
  from public.purchases p left join public.trading_accounts t on t.purchase_id = p.id
  where p.user_id = p_user and p.payment_method = 'referral_reward'
  order by p.created_at desc limit 1;

  with refs as (
    select c.created_at, c.confirmed, c.counted, c.reason, u.email,
           exists (select 1 from public.purchases p
                   where p.user_id = c.referred_user_id and coalesce(p.price_amount, 0) > 0
                     and p.payment_status in ('paid', 'completed')) as paid
    from private.referral_checks(p_user) c
    join auth.users u on u.id = c.referred_user_id
  )
  select jsonb_build_object(
    'code', me.referral_code,
    'clicks', coalesce(me.link_clicks, 0),
    'signups', count(*),
    'confirmed', count(*) filter (where confirmed),
    -- what the contest counts: confirmed sign-ups that passed the checks
    'verified', count(*) filter (where counted),
    'flagged', count(*) filter (where not counted and reason <> 'unconfirmed'),
    'paid', count(*) filter (where paid),
    'earnings', jsonb_build_object(
      'total', coalesce(me.total_earnings, 0),
      'pending', coalesce(me.pending_payout, 0),
      'ratePct', least(100, case when me.commission_rate > 0 then me.commission_rate else coalesce(default_pct, 10) end)
    ),
    'reward', jsonb_build_object(
      'target', terms.target,
      'program', terms.program,
      'size', terms.size,
      'claimed', coalesce(entry.claimed, false),
      'claimedAt', entry.claimed_at,
      'status', entry.claim_status,
      'requestedAt', entry.claim_requested_at,
      'note', entry.review_note,
      'purchaseId', reward_purchase,
      'accountId', reward_account
    ),
    'referrals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'email', coalesce(left(split_part(x.email, '@', 1), 2) || '•••@' || split_part(x.email, '@', 2), '—'),
               'joinedAt', x.created_at,
               'verified', x.confirmed,
               'counted', x.counted,
               'reason', case when x.counted then null else x.reason end,
               'paid', x.paid) order by x.created_at desc)
      from (select * from refs order by created_at desc limit 200) x
    ), '[]'::jsonb)
  ) into summary
  from refs;

  return summary;
end $$;

-- public.referral_board: as in 20261126192531_referral_board_returned.sql
create or replace function public.referral_board()
returns table (user_id uuid, email text, display_name text, code text, signups bigint, confirmed bigint, counted bigint,
               flagged bigint, self_flags bigint, networks bigint, returned bigint, linked_referrers bigint,
               first_signup timestamptz, last_signup timestamptz, paid bigint, claimed boolean, claimed_at timestamptz,
               claim_status text, claim_requested_at timestamptz, reward_account uuid, reward_account_status text)
language sql stable security definer set search_path to '' as $$
  with c as (select * from private.referral_checks(null)),
  referrers as (select distinct affiliate_id from public.affiliate_referrals)
  select a.user_id, u.email::text, p.display_name, a.referral_code,
         count(c.referral_id),
         count(c.referral_id) filter (where c.confirmed),
         count(c.referral_id) filter (where c.counted),
         count(c.referral_id) filter (where not c.counted and c.reason <> 'unconfirmed'),
         count(c.referral_id) filter (where c.reason in ('referrer_network', 'referrer_device')),
         count(distinct c.net),
         count(c.referral_id) filter (where exists (select 1 from auth.users ru where ru.id = c.referred_user_id
                                                     and ru.last_sign_in_at > ru.created_at + interval '1 hour')),
         (select count(distinct other.user_id) from public.account_networks mine
            join public.account_networks other on other.net = mine.net and other.user_id <> mine.user_id
            join referrers r on r.affiliate_id = other.user_id
          where mine.user_id = a.user_id),
         min(c.created_at), max(c.created_at),
         count(c.referral_id) filter (where exists (select 1 from public.purchases pu
                                                    where pu.user_id = c.referred_user_id and coalesce(pu.price_amount, 0) > 0
                                                      and pu.payment_status in ('paid', 'completed'))),
         coalesce(e.claimed, false), e.claimed_at, e.claim_status, e.claim_requested_at,
         (select t.id from public.purchases rp join public.trading_accounts t on t.purchase_id = rp.id
          where rp.user_id = a.user_id and rp.payment_method = 'referral_reward' order by rp.created_at desc limit 1),
         (select t.status from public.purchases rp join public.trading_accounts t on t.purchase_id = rp.id
          where rp.user_id = a.user_id and rp.payment_method = 'referral_reward' order by rp.created_at desc limit 1)
  from public.affiliates a
  join auth.users u on u.id = a.user_id
  left join public.profiles p on p.id = a.user_id
  left join public.contest_entries e on e.user_id = a.user_id
  left join c on c.affiliate_id = a.user_id
  group by a.user_id, u.email, p.display_name, a.referral_code, e.claimed, e.claimed_at, e.claim_status, e.claim_requested_at
  having count(c.referral_id) > 0 or coalesce(e.claimed, false) or e.claim_status is not null
  order by (e.claim_status = 'held') desc nulls last, 7 desc, 5 desc
$$;

drop function if exists public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text);
drop function if exists public.referral_reward_offer(uuid);
drop function if exists private.referral_reward_state(uuid);
drop function if exists private.referral_round();

select cron.unschedule(jobid) from cron.job where jobname = 'tpp-referral-rewards';
select cron.schedule('tpp-referral-rewards', '*/5 * * * *', 'select private.sweep_referral_rewards()');
