-- Contest claims no longer wait for an admin when enough sign-ups count.
--
-- Until now a claim was held for review when any sign-up had failed the checks, and the review setting
-- was 'always', so every 10K reward account had to be approved by hand. A sign-up that fails the checks
-- (the referrer's own network or device, a network or device an earlier sign-up used, no network seen,
-- email not confirmed) is already left out of the count, so a claim with the target reached on sign-ups
-- that pass is granted at once. 'always' stays available in the admin contest page for a campaign that
-- should be reviewed by hand.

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

insert into public.admin_settings (key, value, category)
values ('referral_claim_review', to_jsonb('auto'::text), 'trading')
on conflict (key) do update set value = excluded.value, updated_at = now();

-- Claims already waiting with the target reached on sign-ups that pass: grant them now. The website
-- creates the trading account the next time the trader opens the dashboard (settlePendingReward).
do $$
declare
  waiting record;
  terms record;
  counted integer;
begin
  select * into terms from private.referral_terms();
  for waiting in
    select e.user_id from public.contest_entries e where e.claim_status = 'held' and not e.claimed
  loop
    select count(*) filter (where c.counted) into counted from private.referral_checks(waiting.user_id) c;
    if counted >= terms.target then
      perform private.grant_referral_reward(waiting.user_id, counted, null);
      insert into public.user_notifications (user_id, type, title, body, link)
      values (waiting.user_id, 'contest_reward', 'Your free account is approved',
              'Your contest reward is approved. Open the Contest page to see your new account.', '/dashboard/contest');
    end if;
  end loop;
end $$;
