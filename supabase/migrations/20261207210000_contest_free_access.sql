-- Referral contest, second round: 10 sign-ups that count unlock a free Access account, taken at checkout.
--
-- Until now 20 sign-ups that count gave a free $10K 3-Step, created without a Claim click (a cron sweep and the
-- website granted it). From this round:
--   * 10 sign-ups that count unlock the reward. The checks are unchanged (confirmed email, the friend's own
--     device and connection, private.referral_checks).
--   * The reward is an Access account in any size the program offers; checkout opens on $100K. The $5 start fee
--     is waived. As with every Access account, the account fee for the size is due within
--     access_activation_hours (48) of passing Phase 2, before the funded account is issued: the reward purchase
--     carries that fee in activation_fee, which provisionNextPhase() reads from the purchase.
--   * Nothing is granted automatically any more. The trader presses Claim, checkout opens, and the order is
--     created by redeem_referral_reward(), at $0 today. The five-minute cron sweep now only tells a trader once
--     that the reward is unlocked.
--   * One claim per person per round (admin setting referral_reward_round). Traders who received the 3-Step in
--     the first round can claim this round too, on the sign-ups that count today.
--
-- The first round's claims stay in contest_entries as they were; this round's live in contest_claims.
-- Rollback: supabase/rollbacks/20261207210000_contest_free_access.down.sql.

create table if not exists public.contest_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  round text not null,
  -- 'held': waits for an admin (review mode 'always'); 'approved': may check out; 'rejected': declined
  status text check (status in ('held', 'approved', 'rejected')),
  -- sign-ups that counted when the claim last changed
  verified integer,
  requested_at timestamptz,
  notified_at timestamptz,
  review_note text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  purchase_id uuid references public.purchases (id) on delete set null,
  -- set once the reward is taken: the trader can't claim again in this round
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contest_claims_user_round_key unique (user_id, round),
  constraint contest_claims_purchase_key unique (purchase_id)
);

comment on table public.contest_claims is
  'Referral contest claims: one row per trader and contest round (admin setting referral_reward_round). claimed_at is set once the reward is taken.';

alter table public.contest_claims enable row level security;
drop policy if exists "Traders read their own contest claims" on public.contest_claims;
create policy "Traders read their own contest claims" on public.contest_claims
  for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete, truncate on public.contest_claims from anon, authenticated;

insert into public.admin_settings (key, value, category) values
  ('referral_reward_target', to_jsonb(10), 'trading'),
  ('referral_reward_program', to_jsonb('access'::text), 'trading'),
  ('referral_reward_size', to_jsonb(100000), 'trading'),
  ('referral_reward_round', to_jsonb('access-2026-12'::text), 'trading')
on conflict (key) do update set value = excluded.value, updated_at = now();

create or replace function private.referral_terms(out target integer, out program text, out size numeric)
returns record
language sql
stable
security definer
set search_path to ''
as $function$
  select
    coalesce((select (s.value #>> '{}')::integer from public.admin_settings s
              where s.key = 'referral_reward_target' and (s.value #>> '{}') ~ '^[1-9][0-9]{0,5}$'), 10),
    coalesce((select nullif(trim(s.value #>> '{}'), '') from public.admin_settings s
              where s.key = 'referral_reward_program'), 'access'),
    coalesce((select (s.value #>> '{}')::numeric from public.admin_settings s
              where s.key = 'referral_reward_size' and (s.value #>> '{}') ~ '^[0-9]{1,9}([.][0-9]+)?$'), 100000)
$function$;

/** The contest round claims belong to. A new value lets every trader claim once more. */
create or replace function private.referral_round()
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select nullif(trim(s.value #>> '{}'), '') from public.admin_settings s
                   where s.key = 'referral_reward_round'), 'access-2026-12')
$function$;

/**
 * Where a trader stands in this round. reason:
 *   checkout        may take the reward now
 *   review          enough sign-ups count, but every claim waits for an admin: Claim asks for the review
 *   held            waiting for that review
 *   not_enough      fewer sign-ups count than the target
 *   rejected        declined by an admin
 *   already_claimed the reward of this round was taken
 */
create or replace function private.referral_reward_state(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_terms record;
  v_round text := private.referral_round();
  v_review boolean;
  v_counted integer;
  v_flagged integer;
  v_claim public.contest_claims%rowtype;
  v_claimed boolean;
  v_reason text;
begin
  select * into v_terms from private.referral_terms();
  select coalesce(trim(s.value #>> '{}') = 'always', false) into v_review
  from public.admin_settings s where s.key = 'referral_claim_review';
  v_review := coalesce(v_review, false);

  select count(*) filter (where c.counted), count(*) filter (where not c.counted and c.reason <> 'unconfirmed')
  into v_counted, v_flagged
  from private.referral_checks(p_user) c;

  select * into v_claim from public.contest_claims k where k.user_id = p_user and k.round = v_round;
  v_claimed := v_claim.claimed_at is not null;

  v_reason := case
    when v_claimed then 'already_claimed'
    when v_claim.status = 'rejected' then 'rejected'
    -- an admin approved it: the count is not checked again
    when v_claim.status = 'approved' then 'checkout'
    when v_counted < v_terms.target then case when v_claim.status = 'held' then 'held' else 'not_enough' end
    when v_review then case when v_claim.status = 'held' then 'held' else 'review' end
    else 'checkout'
  end;

  return jsonb_build_object(
    'reason', v_reason,
    'verified', v_counted,
    'flagged', v_flagged,
    'target', v_terms.target,
    'program', v_terms.program,
    'size', v_terms.size,
    'round', v_round,
    'review', v_review,
    'status', v_claim.status,
    'claimed', v_claimed,
    'claimedAt', v_claim.claimed_at,
    'requestedAt', v_claim.requested_at,
    'note', v_claim.review_note,
    'purchaseId', v_claim.purchase_id
  );
end $function$;

/** The checkout page asks this before it offers the free order. Nothing is written. */
create or replace function public.referral_reward_offer(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_state jsonb := private.referral_reward_state(p_user);
begin
  return v_state || jsonb_build_object('ok', v_state ->> 'reason' = 'checkout');
end $function$;

/**
 * The Claim button. With enough sign-ups the trader may go to checkout (ok = true); nothing is granted here.
 * When every claim is reviewed (referral_claim_review = 'always') it asks for the review instead and holds.
 */
create or replace function public.claim_referral_reward(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_state jsonb;
begin
  if p_user is null then
    raise exception 'User required' using errcode = '22023';
  end if;

  -- one claim at a time per user
  perform 1 from auth.users u where u.id = p_user and u.deleted_at is null for no key update;
  if not found then
    raise exception 'User does not exist' using errcode = '23503';
  end if;

  v_state := private.referral_reward_state(p_user);

  if v_state ->> 'reason' = 'review' then
    insert into public.contest_claims as k (user_id, round, status, verified, requested_at)
    values (p_user, v_state ->> 'round', 'held', (v_state ->> 'verified')::integer, now())
    on conflict (user_id, round) do update
      set status = 'held', verified = excluded.verified, requested_at = now();

    insert into public.admin_notifications (type, severity, title, message, entity_type, entity_id, user_id)
    values ('fraud_alert', 'warning', 'Contest claim waiting for review',
            (v_state ->> 'verified') || ' sign-ups count, ' || (v_state ->> 'flagged') || ' failed the checks',
            'contest_claim', p_user::text, p_user);

    return v_state || jsonb_build_object('ok', false, 'reason', 'held', 'status', 'held');
  end if;

  if v_state ->> 'reason' = 'checkout' then
    -- for the admin board: when the trader first asked
    insert into public.contest_claims as k (user_id, round, verified, requested_at)
    values (p_user, v_state ->> 'round', (v_state ->> 'verified')::integer, now())
    on conflict (user_id, round) do update
      set verified = excluded.verified, requested_at = coalesce(k.requested_at, now());
    return v_state || jsonb_build_object('ok', true);
  end if;

  return v_state || jsonb_build_object('ok', false);
end $function$;

/**
 * The free order from checkout: creates the reward purchase (nothing to pay today) and closes this round's
 * claim, in one transaction under the trader's row lock, so a second order (two tabs, a double click) finds the
 * claim taken. The website prices the order with the same rules as every checkout; this checks the program,
 * the size, the add-ons and that the account fee due after passing is never below the listed fee.
 */
create or replace function public.redeem_referral_reward(
  p_user uuid,
  p_size numeric,
  p_addons jsonb default '[]'::jsonb,
  p_activation_fee numeric default null,
  p_platform text default null,
  p_full_name text default null,
  p_country text default null,
  p_address text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_state jsonb;
  v_program public.tpp_programs%rowtype;
  v_fee numeric;
  v_addons jsonb := coalesce(p_addons, '[]'::jsonb);
  v_activation numeric;
  v_email text;
  v_name text;
  v_order text;
  v_purchase uuid;
begin
  if p_user is null then
    raise exception 'User required' using errcode = '22023';
  end if;

  perform 1 from auth.users u where u.id = p_user and u.deleted_at is null for no key update;
  if not found then
    raise exception 'User does not exist' using errcode = '23503';
  end if;

  v_state := private.referral_reward_state(p_user);
  if v_state ->> 'reason' <> 'checkout' then
    return v_state || jsonb_build_object('ok', false);
  end if;

  select * into v_program from public.tpp_programs p where p.key = v_state ->> 'program' and p.is_active;
  if not found then
    return v_state || jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;
  select f.fee into v_fee from public.tpp_program_fees f where f.program_key = v_program.key and f.account_size = p_size;
  if not found then
    return v_state || jsonb_build_object('ok', false, 'reason', 'size');
  end if;

  if jsonb_typeof(v_addons) <> 'array' then
    raise exception 'Add-ons must be a list' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_addons) e
             where jsonb_typeof(e) <> 'string'
                or (e #>> '{}') not in ('split-100', 'no-min-days', 'free-retry', 'free-retry-included')) then
    raise exception 'Unknown add-on' using errcode = '22023';
  end if;

  -- Access (pay after pass): the account fee stays due after passing and is never below the listed fee
  if v_program.pay_after_pass then
    if p_activation_fee is null or p_activation_fee < v_fee then
      raise exception 'The fee due after passing must be at least %', v_fee using errcode = '22023';
    end if;
    v_activation := round(p_activation_fee, 2);
  end if;

  select u.email into v_email from auth.users u where u.id = p_user;
  select coalesce(nullif(trim(p_full_name), ''),
                  nullif(trim(concat_ws(' ', pr.first_name, pr.last_name)), ''),
                  nullif(trim(pr.display_name), ''),
                  split_part(coalesce(v_email, ''), '@', 1))
  into v_name
  from (select 1) one left join public.profiles pr on pr.id = p_user;

  v_order := 'REFERRAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.purchases (user_id, order_id, full_name, email, country, address, program_key, account_size,
                                price_amount, base_fee, discount_amount, activation_fee, addons, platform,
                                payment_status, payment_method, kind, paid_at)
  values (p_user, v_order, left(coalesce(v_name, ''), 160), coalesce(v_email, ''),
          nullif(left(trim(p_country), 80), ''), nullif(left(trim(p_address), 300), ''),
          v_program.key, p_size, 0, v_fee, 0, v_activation, v_addons, nullif(left(trim(p_platform), 80), ''),
          'paid', 'referral_reward', 'challenge', now())
  returning id into v_purchase;

  insert into public.contest_claims as k (user_id, round, status, verified, requested_at, purchase_id, claimed_at)
  values (p_user, v_state ->> 'round', 'approved', (v_state ->> 'verified')::integer, now(), v_purchase, now())
  on conflict (user_id, round) do update
    set status = 'approved', verified = excluded.verified, requested_at = coalesce(k.requested_at, now()),
        purchase_id = excluded.purchase_id, claimed_at = excluded.claimed_at;

  return jsonb_build_object('ok', true, 'purchaseId', v_purchase, 'orderId', v_order, 'program', v_program.key,
                            'size', p_size, 'activationFee', v_activation, 'addons', v_addons);
end $function$;

/**
 * Admin decision on this round's claim: 'approve' lets the trader take the reward at checkout (it creates
 * nothing by itself), 'reject' declines it with a note the trader sees, 'reset' lets them claim again.
 */
create or replace function public.review_referral_claim(p_user uuid, p_admin uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_round text := private.referral_round();
  v_claim public.contest_claims%rowtype;
  v_counted integer;
begin
  if p_decision not in ('approve', 'reject', 'reset') then
    raise exception 'Decision must be approve, reject or reset' using errcode = '22023';
  end if;
  perform 1 from auth.users u where u.id = p_user for no key update;
  select * into v_claim from public.contest_claims k where k.user_id = p_user and k.round = v_round for update;
  if found and v_claim.claimed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already_claimed');
  end if;

  if p_decision = 'approve' then
    select count(*) filter (where c.counted) into v_counted from private.referral_checks(p_user) c;
    insert into public.contest_claims as k (user_id, round, status, verified, requested_at, reviewed_by, reviewed_at)
    values (p_user, v_round, 'approved', v_counted, now(), p_admin, now())
    on conflict (user_id, round) do update
      set status = 'approved', verified = excluded.verified, requested_at = coalesce(k.requested_at, now()),
          review_note = null, reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at;
    return jsonb_build_object('ok', true);
  end if;

  if v_claim.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_claim');
  end if;
  update public.contest_claims
     set status = case when p_decision = 'reject' then 'rejected' end,
         review_note = case when p_decision = 'reject' then nullif(trim(p_note), '') end,
         reviewed_by = p_admin, reviewed_at = now()
   where id = v_claim.id;
  return jsonb_build_object('ok', true);
end $function$;

/**
 * A reward purchase (any round) whose trading account still has to be created, or null. Nothing is granted
 * here any more: the website calls it on dashboard visits so an account the platform couldn't create at
 * checkout is created later.
 */
create or replace function public.settle_referral_reward(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_reward record;
begin
  if p_user is null then
    return null;
  end if;

  select p.id, p.user_id, p.email, p.program_key, p.account_size, p.addons into v_reward
  from public.purchases p
  where p.user_id = p_user and p.payment_method = 'referral_reward' and p.payment_status = 'paid'
    and not exists (select 1 from public.trading_accounts t where t.purchase_id = p.id)
  order by p.created_at desc
  limit 1;
  if not found then
    return null;
  end if;

  return jsonb_build_object('id', v_reward.id, 'user_id', v_reward.user_id, 'email', v_reward.email,
                            'program_key', v_reward.program_key, 'account_size', v_reward.account_size,
                            'addons', v_reward.addons, 'granted', false);
end $function$;

/** Tells each trader once per round that the reward is unlocked. Grants nothing. Returns how many were told. */
create or replace function private.sweep_referral_rewards()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_terms record;
  v_round text := private.referral_round();
  v_program public.tpp_programs%rowtype;
  v_uid uuid;
  v_counted integer;
  v_told integer := 0;
begin
  select * into v_terms from private.referral_terms();
  select * into v_program from public.tpp_programs p where p.key = v_terms.program;

  for v_uid in
    select c.affiliate_id
    from (select r.affiliate_id from public.affiliate_referrals r group by r.affiliate_id
          having count(*) >= v_terms.target) c
    left join public.contest_claims k on k.user_id = c.affiliate_id and k.round = v_round
    where k.id is null or (k.notified_at is null and k.claimed_at is null and k.status is distinct from 'rejected')
  loop
    begin
      select count(*) filter (where x.counted) into v_counted from private.referral_checks(v_uid) x;
      if v_counted >= v_terms.target then
        insert into public.contest_claims as k (user_id, round, verified, notified_at)
        values (v_uid, v_round, v_counted, now())
        on conflict (user_id, round) do update set verified = excluded.verified, notified_at = now();

        insert into public.user_notifications (user_id, type, title, body, link)
        values (v_uid, 'contest_reward',
                'Your free ' || coalesce(v_program.short_label, v_terms.program) || ' account is unlocked',
                v_counted || ' of your sign-ups count. Press Claim on the Contest page to choose your account'
                  || case when coalesce(v_program.pay_after_pass, false)
                          then ': no start fee, and the account fee is due only after you pass.'
                          else '.' end,
                '/dashboard/contest');
        v_told := v_told + 1;
      end if;
    exception when others then
      raise warning 'referral reward sweep failed for %: %', v_uid, sqlerrm;
    end;
  end loop;
  return v_told;
end $function$;

create or replace function public.referral_summary(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  me public.affiliates%rowtype;
  terms record;
  v_round text;
  v_review boolean;
  v_program public.tpp_programs%rowtype;
  v_claim public.contest_claims%rowtype;
  v_reward public.purchases%rowtype;
  v_account uuid;
  default_pct numeric;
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
  v_round := private.referral_round();
  select coalesce(trim(s.value #>> '{}') = 'always', false) into v_review
  from public.admin_settings s where s.key = 'referral_claim_review';
  select * into v_program from public.tpp_programs p where p.key = terms.program;
  select * into v_claim from public.contest_claims k where k.user_id = p_user and k.round = v_round;
  if v_claim.purchase_id is not null then
    select * into v_reward from public.purchases p where p.id = v_claim.purchase_id;
    select t.id into v_account from public.trading_accounts t where t.purchase_id = v_claim.purchase_id;
  end if;

  select case when trim(s.value #>> '{}') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$' then (s.value #>> '{}')::numeric end
  into default_pct from public.admin_settings s where s.key = 'affiliate_commission_pct';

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
      -- the size checkout opens on
      'size', terms.size,
      'round', v_round,
      'review', coalesce(v_review, false),
      'payAfterPass', coalesce(v_program.pay_after_pass, false),
      -- the start fee the reward waives (Access)
      'upfront', case when v_program.pay_after_pass then coalesce(v_program.upfront_fee, 0) end,
      'claimed', v_claim.claimed_at is not null,
      'claimedAt', v_claim.claimed_at,
      'status', v_claim.status,
      'requestedAt', v_claim.requested_at,
      'note', v_claim.review_note,
      'purchaseId', v_claim.purchase_id,
      'accountId', v_account,
      'claimedProgram', v_reward.program_key,
      'claimedSize', v_reward.account_size,
      -- due within the activation window after passing (Access)
      'activationFee', v_reward.activation_fee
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
end $function$;

-- The admin board: claims of this round. reward_account stays the trader's latest reward account of any round,
-- so a first-round 3-Step can still be found and paused from the contest page.
create or replace function public.referral_board()
returns table(user_id uuid, email text, display_name text, code text, signups bigint, confirmed bigint, counted bigint,
              flagged bigint, self_flags bigint, networks bigint, returned bigint, linked_referrers bigint,
              first_signup timestamp with time zone, last_signup timestamp with time zone, paid bigint, claimed boolean,
              claimed_at timestamp with time zone, claim_status text, claim_requested_at timestamp with time zone,
              reward_account uuid, reward_account_status text)
language sql
stable
security definer
set search_path to ''
as $function$
  with c as (select * from private.referral_checks(null)),
  referrers as (select distinct affiliate_id from public.affiliate_referrals),
  claims as (select * from public.contest_claims cc where cc.round = private.referral_round())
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
         k.claimed_at is not null, k.claimed_at, k.status, k.requested_at,
         (select t.id from public.purchases rp join public.trading_accounts t on t.purchase_id = rp.id
          where rp.user_id = a.user_id and rp.payment_method = 'referral_reward' order by rp.created_at desc limit 1),
         (select t.status from public.purchases rp join public.trading_accounts t on t.purchase_id = rp.id
          where rp.user_id = a.user_id and rp.payment_method = 'referral_reward' order by rp.created_at desc limit 1)
  from public.affiliates a
  join auth.users u on u.id = a.user_id
  left join public.profiles p on p.id = a.user_id
  left join claims k on k.user_id = a.user_id
  left join c on c.affiliate_id = a.user_id
  group by a.user_id, u.email, p.display_name, a.referral_code, k.claimed_at, k.status, k.requested_at
  having count(c.referral_id) > 0 or k.claimed_at is not null or k.status is not null
  order by (k.status = 'held' and k.claimed_at is null) desc nulls last, 7 desc, 5 desc
$function$;

revoke all on function private.referral_round() from public, anon, authenticated;
revoke all on function private.referral_reward_state(uuid) from public, anon, authenticated;
revoke all on function private.sweep_referral_rewards() from public, anon, authenticated;
revoke all on function public.referral_reward_offer(uuid) from public, anon, authenticated;
grant execute on function public.referral_reward_offer(uuid) to service_role;
revoke all on function public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text) to service_role;

-- same job, same name: it now only sends the unlocked notice
select cron.unschedule(jobid) from cron.job where jobname = 'tpp-referral-rewards';
select cron.schedule('tpp-referral-rewards', '*/5 * * * *', 'select private.sweep_referral_rewards()');
