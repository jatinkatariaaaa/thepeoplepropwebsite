-- Run with psql -v ON_ERROR_STOP=1 against a disposable test database with the migrations applied.
-- Covers supabase/migrations/20261207171145_contest_free_access.sql: 10 sign-ups that count unlock the reward,
-- the free Access order from checkout (no start fee, the listed fee due after passing), one claim per person per
-- round (first-round 3-Step winners included), review mode, the unlocked notice and the provisioning retry.
begin;

create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then
    raise exception 'FAILED: %', p_what;
  end if;
end $$;

-- a trader with a referral link
create function pg_temp.trader(p_label text) returns uuid language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, email_confirmed_at, created_at)
  values (v_id, 'qa-' || p_label || '-' || left(v_id::text, 8) || '@example.test', now(), now() - interval '40 days');
  insert into public.profiles (id, email, first_name, last_name) values (v_id, 'qa@example.test', 'QA', p_label)
  on conflict (id) do nothing;
  insert into public.affiliates (user_id, referral_code) values (v_id, 'qa' || replace(v_id::text, '-', ''))
  on conflict (user_id) do nothing;
  return v_id;
end $$;

-- friends who signed up through the link, each on their own connection and device: they all count
create function pg_temp.friends(p_referrer uuid, p_count integer, p_tag integer) returns void language plpgsql as $$
declare
  v_friend uuid;
begin
  for i in 1..p_count loop
    v_friend := gen_random_uuid();
    insert into auth.users (id, email, email_confirmed_at, created_at)
    values (v_friend, 'qa-friend-' || left(v_friend::text, 13) || '@example.test', now(), now());
    insert into public.affiliate_referrals (affiliate_id, referred_user_id, created_at)
    values (p_referrer, v_friend, now() - make_interval(secs => i));
    insert into public.referral_signups (referred_user_id, net, device_id, source)
    values (v_friend, 'v4:198.18.' || p_tag || '.' || i, gen_random_uuid()::text, 'app');
  end loop;
end $$;

-- the call fails with invalid_parameter_value
create function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when sqlstate '22023' then
  return true;
end $$;

do $test$
declare
  fresh uuid := pg_temp.trader('fresh');        -- never claimed anything
  winner uuid := pg_temp.trader('winner');      -- took the free 3-Step in the first round
  nine uuid := pg_temp.trader('nine');          -- one sign-up short
  reviewed uuid := pg_temp.trader('reviewed');  -- claims while every claim is reviewed
  declined uuid := pg_temp.trader('declined');
  notice uuid := pg_temp.trader('notice');
  fee5k numeric := (select f.fee from public.tpp_program_fees f where f.program_key = 'access' and f.account_size = 5000);
  fee25k numeric := (select f.fee from public.tpp_program_fees f where f.program_key = 'access' and f.account_size = 25000);
  fee100k numeric := (select f.fee from public.tpp_program_fees f where f.program_key = 'access' and f.account_size = 100000);
  fee400k numeric := (select f.fee from public.tpp_program_fees f where f.program_key = 'access' and f.account_size = 400000);
  r jsonb;
  s jsonb;
  p public.purchases%rowtype;
  k public.contest_claims%rowtype;
  old_reward uuid;
  n integer;
begin
  perform pg_temp.check((select t.target = 10 and t.program = 'access' and t.size = 100000 from private.referral_terms() t),
                        'the terms are 10 sign-ups, Access, $100K');
  perform pg_temp.check((select count(*) = 1 from cron.job j where j.jobname = 'tpp-referral-rewards'), 'the sweep is scheduled once');
  perform pg_temp.check((select c.relrowsecurity from pg_class c where c.oid = 'public.contest_claims'::regclass), 'contest_claims has RLS');
  perform pg_temp.check(not has_function_privilege('authenticated', 'public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text)', 'execute')
                        and not has_function_privilege('anon', 'public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text)', 'execute')
                        and has_function_privilege('service_role', 'public.redeem_referral_reward(uuid, numeric, jsonb, numeric, text, text, text, text)', 'execute'),
                        'only the server can redeem');
  perform pg_temp.check(not has_function_privilege('authenticated', 'public.referral_reward_offer(uuid)', 'execute'), 'only the server reads offers');

  perform pg_temp.friends(fresh, 10, 1);
  perform pg_temp.friends(winner, 12, 2);
  perform pg_temp.friends(nine, 9, 3);
  perform pg_temp.friends(reviewed, 10, 4);
  perform pg_temp.friends(declined, 10, 5);
  perform pg_temp.friends(notice, 10, 6);

  -- the first round gave the winner a free $10K 3-Step, with its account
  insert into public.purchases (user_id, order_id, full_name, email, program_key, account_size, price_amount, base_fee,
                                payment_status, payment_method, kind, paid_at, created_at)
  values (winner, 'REFERRAL-QA' || left(replace(winner::text, '-', ''), 8), 'QA winner', 'qa@example.test', '3-step', 10000,
          0, 0, 'paid', 'referral_reward', 'challenge', now() - interval '5 days', now() - interval '5 days')
  returning id into old_reward;
  insert into public.trading_accounts (user_id, account_number, login, password, starting_balance, program_key, purchase_id)
  values (winner, 'QA-' || left(old_reward::text, 13), 'QA-' || left(old_reward::text, 13), 'sso', 10000, '3-step', old_reward);
  insert into public.contest_entries (user_id, referral_code, referral_count, target, claimed, claimed_at, claim_status)
  select winner, a.referral_code, 20, 20, true, now() - interval '5 days', 'approved' from public.affiliates a where a.user_id = winner;

  -- 9 sign-ups that count: not yet
  r := public.referral_reward_offer(nine);
  perform pg_temp.check(r ->> 'reason' = 'not_enough' and (r ->> 'verified')::int = 9 and not (r ->> 'ok')::boolean, 'nine sign-ups are not enough');
  r := public.claim_referral_reward(nine);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'not_enough', 'Claim refuses at nine');
  r := public.redeem_referral_reward(nine, 100000, '[]'::jsonb, fee100k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'not_enough', 'checkout refuses at nine');
  perform pg_temp.check(not exists (select 1 from public.purchases x where x.user_id = nine), 'nothing was created at nine');

  -- 10: Claim opens checkout and creates nothing by itself
  r := public.referral_reward_offer(fresh);
  perform pg_temp.check((r ->> 'ok')::boolean and r ->> 'reason' = 'checkout' and (r ->> 'verified')::int = 10, 'ten sign-ups unlock the reward');
  r := public.claim_referral_reward(fresh);
  perform pg_temp.check((r ->> 'ok')::boolean and r ->> 'reason' = 'checkout', 'Claim sends the trader to checkout');
  select * into k from public.contest_claims c where c.user_id = fresh;
  perform pg_temp.check(k.requested_at is not null and k.claimed_at is null and k.purchase_id is null, 'Claim only records the request');
  perform pg_temp.check(not exists (select 1 from public.purchases x where x.user_id = fresh), 'Claim grants nothing');

  -- checkout guards: the fee after passing, the size, the add-ons
  perform pg_temp.check(pg_temp.refused(format('select public.redeem_referral_reward(%L, 100000, %L, %s)', fresh, '[]', fee100k - 5)),
                        'a fee due after passing below the listed fee is refused');
  perform pg_temp.check(pg_temp.refused(format('select public.redeem_referral_reward(%L, 100000, %L, null)', fresh, '[]')),
                        'an Access reward without the fee due after passing is refused');
  perform pg_temp.check(pg_temp.refused(format('select public.redeem_referral_reward(%L, 100000, %L, %s)', fresh, '["gold"]', fee100k)),
                        'unknown add-ons are refused');
  perform pg_temp.check(pg_temp.refused(format('select public.redeem_referral_reward(%L, 100000, %L, %s)', fresh, '{"a":1}', fee100k)),
                        'add-ons must be a list');
  r := public.redeem_referral_reward(fresh, 12345, '[]'::jsonb, fee100k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'size', 'a size Access does not offer is refused');
  perform pg_temp.check(not exists (select 1 from public.purchases x where x.user_id = fresh), 'refused orders create nothing');

  -- the free $100K Access order
  r := public.redeem_referral_reward(fresh, 100000, '["free-retry-included"]'::jsonb, fee100k, 'TPP TERMINAL', 'QA Fresh', 'India', '1 Test Street');
  perform pg_temp.check((r ->> 'ok')::boolean, 'the free order is created');
  select * into p from public.purchases x where x.id = (r ->> 'purchaseId')::uuid;
  perform pg_temp.check(p.user_id = fresh and p.price_amount = 0 and p.payment_status = 'paid' and p.payment_method = 'referral_reward'
                        and p.kind = 'challenge' and p.program_key = 'access' and p.account_size = 100000 and p.paid_at is not null,
                        'a paid $0 Access $100K order');
  perform pg_temp.check(p.activation_fee = fee100k and p.base_fee = fee100k and p.discount_amount = 0,
                        'the full listed fee is due after passing');
  perform pg_temp.check(p.addons = '["free-retry-included"]'::jsonb and p.platform = 'TPP TERMINAL' and p.full_name = 'QA Fresh'
                        and p.country = 'India' and p.address = '1 Test Street' and p.order_id like 'REFERRAL-%',
                        'the order keeps the checkout details');
  select * into k from public.contest_claims c where c.user_id = fresh;
  perform pg_temp.check(k.claimed_at is not null and k.purchase_id = p.id and k.status = 'approved' and k.verified = 10, 'the claim is closed');

  -- once per person: a second order, a second Claim, an admin reset
  r := public.redeem_referral_reward(fresh, 400000, '[]'::jsonb, fee400k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'already_claimed', 'a second free order is refused');
  r := public.claim_referral_reward(fresh);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'already_claimed', 'Claim says it was taken');
  r := public.review_referral_claim(fresh, null, 'reset');
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'already_claimed', 'an admin cannot reopen a taken reward');
  perform pg_temp.check((select count(*) from public.purchases x where x.user_id = fresh and x.payment_method = 'referral_reward') = 1,
                        'one reward purchase');

  -- the account the platform could not create at checkout is created on a later visit
  s := public.settle_referral_reward(fresh);
  perform pg_temp.check(s ->> 'id' = p.id::text and s -> 'addons' ? 'free-retry-included' and not (s ->> 'granted')::boolean,
                        'settle returns the reward that has no account, with its add-ons');
  insert into public.trading_accounts (user_id, account_number, login, password, starting_balance, program_key, purchase_id)
  values (fresh, 'QA-' || left(p.id::text, 13), 'QA-' || left(p.id::text, 13), 'sso', 100000, 'access', p.id);
  perform pg_temp.check(public.settle_referral_reward(fresh) is null, 'settle has nothing to do once the account exists');
  perform pg_temp.check(public.settle_referral_reward(nine) is null, 'settle grants nothing');

  s := public.referral_summary(fresh);
  perform pg_temp.check((s -> 'reward' ->> 'claimed')::boolean and (s -> 'reward' ->> 'target')::int = 10
                        and s -> 'reward' ->> 'program' = 'access' and (s -> 'reward' ->> 'size')::numeric = 100000
                        and (s -> 'reward' ->> 'claimedSize')::numeric = 100000 and (s -> 'reward' ->> 'activationFee')::numeric = fee100k
                        and (s -> 'reward' ->> 'upfront')::numeric = 5 and (s -> 'reward' ->> 'payAfterPass')::boolean
                        and s -> 'reward' ->> 'accountId' is not null and s -> 'reward' ->> 'purchaseId' = p.id::text
                        and (s ->> 'verified')::int = 10 and jsonb_array_length(s -> 'referrals') = 10,
                        'the summary shows the claimed reward');
  s := public.referral_summary(nine);
  perform pg_temp.check(not (s -> 'reward' ->> 'claimed')::boolean and s -> 'reward' ->> 'status' is null and (s ->> 'verified')::int = 9,
                        'the summary of an open claim');

  -- first-round 3-Step winners claim this round too, once
  r := public.referral_reward_offer(winner);
  perform pg_temp.check((r ->> 'ok')::boolean and (r ->> 'verified')::int = 12, 'a first-round winner can claim this round');
  r := public.redeem_referral_reward(winner, 400000, '[]'::jsonb, fee400k);
  perform pg_temp.check((r ->> 'ok')::boolean and (r ->> 'activationFee')::numeric = fee400k, 'a first-round winner takes a $400K Access');
  s := public.settle_referral_reward(winner);
  perform pg_temp.check(s ->> 'id' = r ->> 'purchaseId' and s ->> 'program_key' = 'access', 'settle picks the new reward, not the 3-Step');
  r := public.redeem_referral_reward(winner, 5000, '[]'::jsonb, fee5k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'already_claimed', 'and only once');
  perform pg_temp.check((select count(*) from public.purchases x where x.user_id = winner and x.payment_method = 'referral_reward') = 2,
                        'the 3-Step and the Access reward');

  -- review mode: Claim asks for a review, checkout can't skip it, an approval opens checkout
  update public.admin_settings set value = to_jsonb('always'::text) where key = 'referral_claim_review';
  r := public.referral_reward_offer(reviewed);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'review' and (r ->> 'review')::boolean, 'review mode asks first');
  r := public.redeem_referral_reward(reviewed, 100000, '[]'::jsonb, fee100k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'review', 'checkout cannot skip the review');
  r := public.claim_referral_reward(reviewed);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'held' and r ->> 'status' = 'held', 'Claim holds for review');
  perform pg_temp.check(exists (select 1 from public.admin_notifications x where x.entity_id = reviewed::text and x.entity_type = 'contest_claim'),
                        'the admins are told');
  r := public.redeem_referral_reward(reviewed, 100000, '[]'::jsonb, fee100k);
  perform pg_temp.check(not (r ->> 'ok')::boolean and r ->> 'reason' = 'held', 'a held claim cannot check out');
  r := public.review_referral_claim(reviewed, null, 'approve');
  perform pg_temp.check((r ->> 'ok')::boolean, 'an admin approves');
  perform pg_temp.check(not exists (select 1 from public.purchases x where x.user_id = reviewed), 'approval creates nothing by itself');
  r := public.redeem_referral_reward(reviewed, 25000, '[]'::jsonb, fee25k);
  perform pg_temp.check((r ->> 'ok')::boolean, 'an approved claim checks out');

  r := public.claim_referral_reward(declined);
  perform pg_temp.check(r ->> 'reason' = 'held', 'held for review');
  r := public.review_referral_claim(declined, null, 'reject', 'Several sign-ups came from one office');
  perform pg_temp.check((r ->> 'ok')::boolean, 'an admin declines');
  r := public.claim_referral_reward(declined);
  perform pg_temp.check(r ->> 'reason' = 'rejected' and r ->> 'note' = 'Several sign-ups came from one office', 'the trader sees the note');
  r := public.redeem_referral_reward(declined, 100000, '[]'::jsonb, fee100k);
  perform pg_temp.check(r ->> 'reason' = 'rejected', 'a declined claim cannot check out');
  r := public.review_referral_claim(declined, null, 'reset');
  perform pg_temp.check((r ->> 'ok')::boolean, 'an admin resets');
  r := public.claim_referral_reward(declined);
  perform pg_temp.check(r ->> 'reason' = 'held', 'after a reset the trader can ask again');

  -- back to automatic claims: a claim held under review mode can check out
  update public.admin_settings set value = to_jsonb('auto'::text) where key = 'referral_claim_review';
  r := public.referral_reward_offer(declined);
  perform pg_temp.check((r ->> 'ok')::boolean, 'held claims check out once review is off');

  -- the unlocked notice: once per trader and round, never for taken or short claims
  n := private.sweep_referral_rewards();
  perform pg_temp.check(n >= 1, 'the sweep tells someone');
  perform pg_temp.check((select count(*) from public.user_notifications x where x.user_id = notice and x.type = 'contest_reward'
                         and x.title = 'Your free Access account is unlocked' and x.link = '/dashboard/contest') = 1,
                        'the trader is told the reward is unlocked');
  perform pg_temp.check((select c.notified_at is not null and c.claimed_at is null from public.contest_claims c where c.user_id = notice),
                        'the notice is remembered, nothing is granted');
  perform pg_temp.check(not exists (select 1 from public.purchases x where x.user_id = notice), 'the sweep grants nothing');
  perform private.sweep_referral_rewards();
  perform pg_temp.check((select count(*) from public.user_notifications x where x.user_id = notice and x.type = 'contest_reward') = 1,
                        'told once');
  perform pg_temp.check(not exists (select 1 from public.user_notifications x where x.user_id in (fresh, winner, nine) and x.type = 'contest_reward'),
                        'no notice for taken or short claims');

  -- the admin board shows this round
  perform pg_temp.check(exists (select 1 from public.referral_board() b where b.user_id = fresh and b.claimed and b.claim_status = 'approved'
                                and b.reward_account is not null and b.counted = 10), 'the board shows the taken reward');
  perform pg_temp.check(exists (select 1 from public.referral_board() b where b.user_id = nine and not b.claimed and b.counted = 9),
                        'the board shows open claims');
  perform pg_temp.check(exists (select 1 from public.referral_board() b where b.user_id = winner and b.claimed), 'the board shows this round for winners');

  -- a new round lets everyone claim once more
  update public.admin_settings set value = to_jsonb('qa-next-round'::text) where key = 'referral_reward_round';
  r := public.referral_reward_offer(fresh);
  perform pg_temp.check((r ->> 'ok')::boolean, 'a new round opens a new claim');
end $test$;

rollback;
