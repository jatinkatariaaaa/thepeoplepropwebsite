-- Checkout recovery: one simple code for everyone (owner's request, 2026-12-10).
--
-- Instead of a new code per trader (TPP50-7F3A9C), every trader the reminders reach gets the same two codes:
--   TPP50    50% off the fee of any account of the program they ordered, for 48 hours;
--   TPPBOGO  buy one, get one free on the program and size they ordered, for 72 hours (no account reset).
-- The codes still only work for a trader they were sent to, on the account in their offer, while their offer
-- lasts, and once: checkout asks public.checkout_recovery_code_ok() before it accepts either code. Each trader's
-- own expiry is kept on their checkout_recovery row.
--
-- Both codes start switched off (is_active = false) and are switched on once the website that checks them is
-- live. Switching a code off in the admin panel stops the reminders from offering it. The code's own discount
-- is the one offered; a code above 50% is not offered at all.
--
-- Rollback (removes the whole feature): supabase/rollbacks/20261210163505_checkout_recovery_shared_codes.down.sql

-- 1. Each trader's own expiry for the shared codes.
alter table public.checkout_recovery
  add column if not exists coupon_expires_at timestamptz,
  add column if not exists bogo_expires_at timestamptz;

-- 2. The two codes, off until the website checks them.
insert into public.tpp_coupons (code, discount_pct, max_uses, current_uses, expires_at, is_active, source, bonus_account)
values
  ('TPP50', 50, null, 0, null, false, 'checkout_recovery', false),
  ('TPPBOGO', 0, null, 0, null, false, 'checkout_recovery', true)
on conflict (code) do nothing;

-- The code's own discount is used now.
delete from public.admin_settings where key = 'checkout_recovery_coupon_pct';

-- 3. Checkout asks this before it accepts a checkout-recovery code (service role only).
create or replace function public.checkout_recovery_code_ok(
  p_user_id uuid, p_code text, p_program_key text, p_account_size numeric)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.checkout_recovery r
      join public.purchases p on p.id = r.purchase_id
      join public.tpp_coupons c on c.code = upper(trim(p_code))
     where r.user_id = p_user_id
       and r.closed_at is null
       and p.program_key = p_program_key
       and ((c.id = r.coupon_id and r.coupon_expires_at > now())
            or (c.id = r.bogo_coupon_id and r.bogo_expires_at > now() and p.account_size = p_account_size))
       and not exists (
         select 1 from public.purchases q
          where q.user_id = r.user_id and q.payment_status = 'paid'
            and coalesce(q.price_amount, 0) > 0 and q.paid_at >= p.created_at));
$$;

revoke all on function public.checkout_recovery_code_ok(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.checkout_recovery_code_ok(uuid, text, text, numeric) to service_role;

-- 4. The hourly sweep, offering the shared codes.
create or replace function private.sweep_checkout_recovery()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_since timestamptz;
  v_code_id uuid;
  v_code text;
  v_pct numeric;
  v_bogo_id uuid;
  v_bogo text;
  v_n integer;
  v_sent integer := 0;
begin
  select coalesce((s.value #>> '{}')::boolean, false) into v_enabled
    from public.admin_settings s where s.key = 'checkout_recovery_enabled';
  if not coalesce(v_enabled, false) then
    return 0;
  end if;
  select (s.value #>> '{}')::timestamptz into v_since
    from public.admin_settings s where s.key = 'checkout_recovery_since';

  -- The codes on offer: switched on, not expired, and the discount at most 50%.
  select c.id, c.code, trim_scale(c.discount_pct) into v_code_id, v_code, v_pct
    from public.tpp_coupons c
   where c.source = 'checkout_recovery' and not c.bonus_account and c.is_active
     and (c.expires_at is null or c.expires_at > now())
     and c.discount_pct > 0 and c.discount_pct <= 50
   order by c.created_at
   limit 1;
  select c.id, c.code into v_bogo_id, v_bogo
    from public.tpp_coupons c
   where c.source = 'checkout_recovery' and c.bonus_account and c.is_active
     and (c.expires_at is null or c.expires_at > now())
   order by c.created_at
   limit 1;

  -- Stop following traders who have paid for an order since, or whose profile is no longer active.
  update public.checkout_recovery r
     set closed_at = clock_timestamp(), closed_reason = 'paid'
    from public.purchases o
   where r.closed_at is null
     and o.id = r.purchase_id
     and exists (
       select 1 from public.purchases q
        where q.user_id = r.user_id and q.payment_status = 'paid'
          and coalesce(q.price_amount, 0) > 0 and q.paid_at >= o.created_at);

  update public.checkout_recovery r
     set closed_at = clock_timestamp(), closed_reason = 'ineligible'
   where r.closed_at is null
     and not exists (
       select 1 from public.profiles p where p.id = r.user_id and coalesce(p.status, 'active') = 'active');

  -- Start following the newest unpaid order of each trader: at least an hour old, at most 7 days,
  -- nothing paid since, and no sequence for this trader in the last 30 days.
  insert into public.checkout_recovery (purchase_id, user_id)
  select p.id, p.user_id
    from public.purchases p
    join public.profiles pr on pr.id = p.user_id
   where p.payment_status = 'pending'
     and p.kind = 'challenge'
     and p.payment_method = 'crypto'
     and p.invoice_url is not null
     and coalesce(p.price_amount, 0) > 0
     and p.program_key in ('1-step', '2-step', '3-step', 'instant')
     and p.created_at <= now() - interval '1 hour'
     and p.created_at > now() - interval '7 days'
     and (v_since is null or p.created_at >= v_since)
     and coalesce(pr.status, 'active') = 'active'
     and not exists (
       select 1 from public.purchases n
        where n.user_id = p.user_id and n.payment_status = 'pending' and n.created_at > p.created_at)
     and not exists (
       select 1 from public.purchases q
        where q.user_id = p.user_id and q.payment_status = 'paid'
          and coalesce(q.price_amount, 0) > 0 and q.paid_at >= p.created_at)
     and not exists (
       select 1 from public.checkout_recovery x
        where x.user_id = p.user_id and x.created_at > now() - interval '30 days')
  on conflict (purchase_id) do nothing;

  -- Step 1: the reminder.
  with due as (
    update public.checkout_recovery r
       set reminded_at = clock_timestamp()
     where r.closed_at is null and r.reminded_at is null
    returning r.purchase_id, r.user_id
  )
  insert into public.user_notifications (user_id, type, title, body, link)
  select d.user_id,
         'checkout_reminder',
         'Your order is waiting for payment',
         format('Your %s %s account (order %s) is saved. Finish the payment to get your account.',
                coalesce(g.short_label, p.program_key),
                '$' || to_char(p.account_size / 1000, 'FM999999') || 'K',
                p.order_id),
         '/dashboard'
    from due d
    join public.purchases p on p.id = d.purchase_id
    left join public.tpp_programs g on g.key = p.program_key;
  get diagnostics v_n = row_count;
  v_sent := v_sent + v_n;

  -- Step 2: the discount code, a day after the order (and at least 23 hours after the reminder).
  if v_code_id is not null then
    with due as (
      update public.checkout_recovery r
         set coupon_id = v_code_id,
             coupon_sent_at = clock_timestamp(),
             coupon_expires_at = date_trunc('minute', clock_timestamp()) + interval '48 hours'
        from public.purchases p
       where p.id = r.purchase_id
         and r.closed_at is null
         and r.reminded_at is not null
         and r.coupon_id is null
         and p.created_at <= now() - interval '24 hours'
         and r.reminded_at <= now() - interval '23 hours'
      returning r.user_id, r.coupon_expires_at, p.program_key, p.account_size
    )
    insert into public.user_notifications (user_id, type, title, body, link)
    select d.user_id,
           'checkout_offer',
           format('%s%% off your %s account', v_pct, coalesce(g.short_label, d.program_key)),
           format('Your code %s takes %s%% off the fee of any %s account. It works once, only on your account, until %s.',
                  v_code, v_pct, coalesce(g.short_label, d.program_key),
                  to_char(d.coupon_expires_at at time zone 'UTC', 'FMDD Mon, HH24:MI "UTC"')),
           format('/dashboard/new-challenge?program=%s&size=%s&code=%s',
                  d.program_key, to_char(d.account_size, 'FM999999999'), v_code)
      from due d
      left join public.tpp_programs g on g.key = d.program_key;
    get diagnostics v_n = row_count;
    v_sent := v_sent + v_n;
  end if;

  -- Step 3: buy one, get one free, once the discount code has run out (1-Step, 2-Step and 3-Step only).
  if v_bogo_id is not null then
    with due as (
      update public.checkout_recovery r
         set bogo_coupon_id = v_bogo_id,
             bogo_sent_at = clock_timestamp(),
             bogo_expires_at = date_trunc('minute', clock_timestamp()) + interval '72 hours'
        from public.purchases p
       where p.id = r.purchase_id
         and r.closed_at is null
         and r.bogo_coupon_id is null
         and r.coupon_expires_at <= now()
         and p.program_key in ('1-step', '2-step', '3-step')
      returning r.user_id, r.bogo_expires_at, p.program_key, p.account_size
    )
    insert into public.user_notifications (user_id, type, title, body, link)
    select d.user_id,
           'checkout_offer',
           'Buy one, get one free',
           format('Pay for a %1$s %2$s account with code %3$s and get a second %1$s %2$s account free. The free account takes the place of the account reset. One use, until %4$s.',
                  coalesce(g.short_label, d.program_key),
                  '$' || to_char(d.account_size / 1000, 'FM999999') || 'K',
                  v_bogo,
                  to_char(d.bogo_expires_at at time zone 'UTC', 'FMDD Mon, HH24:MI "UTC"')),
           format('/dashboard/new-challenge?program=%s&size=%s&code=%s',
                  d.program_key, to_char(d.account_size, 'FM999999999'), v_bogo)
      from due d
      left join public.tpp_programs g on g.key = d.program_key;
    get diagnostics v_n = row_count;
    v_sent := v_sent + v_n;
  end if;

  -- The last offer has run out (or, with a code switched off, two weeks have passed).
  update public.checkout_recovery r
     set closed_at = clock_timestamp(), closed_reason = 'finished'
   where r.closed_at is null
     and (r.bogo_expires_at <= now()
          or (r.bogo_coupon_id is null
              and r.coupon_expires_at <= now()
              and not exists (select 1 from public.purchases p
                               where p.id = r.purchase_id and p.program_key in ('1-step', '2-step', '3-step')))
          or r.created_at < now() - interval '14 days');

  return v_sent;
end
$$;

revoke all on function private.sweep_checkout_recovery() from public, anon, authenticated;

-- 5. The dashboard banner: the trader's own expiry for the shared codes.
create or replace function public.my_checkout_offer()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select auth.uid() as id)
  select jsonb_build_object(
    'order', (
      select jsonb_build_object(
               'order_id', p.order_id, 'program_key', p.program_key, 'account_size', p.account_size,
               'amount', p.price_amount, 'created_at', p.created_at)
        from public.purchases p
       where p.user_id = me.id
         and p.payment_status = 'pending'
         and p.kind = 'challenge'
         and p.invoice_url is not null
         and coalesce(p.price_amount, 0) > 0
         and p.created_at > now() - interval '7 days'
         and not exists (
           select 1 from public.purchases q
            where q.user_id = me.id and q.payment_status = 'paid'
              and coalesce(q.price_amount, 0) > 0 and q.paid_at >= p.created_at)
       order by p.created_at desc
       limit 1),
    'offer', (
      select jsonb_build_object(
               'code', c.code, 'discount_pct', c.discount_pct, 'bonus_account', c.bonus_account,
               'program_key', p.program_key, 'account_size', p.account_size,
               'expires_at', case when r.bogo_coupon_id is not null then r.bogo_expires_at else r.coupon_expires_at end)
        from public.checkout_recovery r
        join public.purchases p on p.id = r.purchase_id
        join public.tpp_coupons c on c.id = coalesce(r.bogo_coupon_id, r.coupon_id)
       where r.user_id = me.id
         and r.closed_at is null
         and c.is_active
         and (case when r.bogo_coupon_id is not null then r.bogo_expires_at else r.coupon_expires_at end) > now()
         and not exists (
           select 1 from public.purchases q
            where q.user_id = me.id and q.payment_status = 'paid'
              and coalesce(q.price_amount, 0) > 0 and q.paid_at >= p.created_at)
       order by r.created_at desc
       limit 1))
    from me
   where me.id is not null;
$$;

revoke all on function public.my_checkout_offer() from public, anon;
grant execute on function public.my_checkout_offer() to authenticated;

-- 6. Buy one, get one: the shared code gives one free account per trader per offer, only on the account in
--    their offer and for an order made while it lasted. Other buy-one-get-one codes keep the rules before.
create or replace function public.grant_bonus_account(p_purchase_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  paid public.purchases%rowtype;
  coupon public.tpp_coupons%rowtype;
  offer public.checkout_recovery%rowtype;
  bonus public.purchases%rowtype;
begin
  select * into paid from public.purchases where id = p_purchase_id for update;
  if not found or paid.payment_status is distinct from 'paid' or coalesce(paid.price_amount, 0) <= 0
     or paid.promo_code is null or paid.kind is distinct from 'challenge' or paid.bonus_for_purchase_id is not null then
    return null;
  end if;

  select * into bonus from public.purchases where bonus_for_purchase_id = paid.id;
  if found then
    return to_jsonb(bonus);
  end if;

  select * into coupon from public.tpp_coupons where code = paid.promo_code for update;
  if not found or not coupon.bonus_account then
    return null;
  end if;

  if coupon.source = 'checkout_recovery' then
    select r.* into offer
      from public.checkout_recovery r
      join public.purchases o on o.id = r.purchase_id
     where r.user_id = paid.user_id
       and r.bogo_coupon_id = coupon.id
       and paid.created_at >= r.bogo_sent_at
       and paid.created_at <= r.bogo_expires_at
       and o.program_key = paid.program_key
       and o.account_size = paid.account_size
     order by r.bogo_sent_at desc
     limit 1;
    if not found then
      return null;
    end if;
    -- one free account per offer
    if exists (select 1 from public.purchases b
                where b.user_id = paid.user_id and b.payment_method = 'bogo'
                  and b.promo_code = coupon.code and b.created_at >= offer.bogo_sent_at) then
      return null;
    end if;
  else
    if coupon.user_id is not null and coupon.user_id is distinct from paid.user_id then
      return null;
    end if;
    if coupon.eligible_accounts is not null and not exists (
         select 1 from jsonb_array_elements(coupon.eligible_accounts) a
          where a ->> 'programKey' = paid.program_key and (a ->> 'accountSize')::numeric = paid.account_size) then
      return null;
    end if;
    -- one free account per use of the code
    if (select count(*) from public.purchases b where b.payment_method = 'bogo' and b.promo_code = coupon.code)
         >= coalesce(coupon.max_uses, 1) then
      return null;
    end if;
  end if;

  insert into public.purchases (
    user_id, order_id, full_name, email, country, address, program_key, account_size,
    price_amount, base_fee, discount_amount, addons, platform, kind,
    payment_status, payment_method, promo_code, paid_at, bonus_for_purchase_id)
  values (
    paid.user_id, 'BOGO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    paid.full_name, paid.email, paid.country, paid.address, paid.program_key, paid.account_size,
    0, paid.base_fee, coalesce(paid.base_fee, 0), '[]'::jsonb, paid.platform, 'challenge',
    'paid', 'bogo', coupon.code, clock_timestamp(), paid.id)
  returning * into bonus;

  return to_jsonb(bonus);
end
$$;

revoke all on function public.grant_bonus_account(uuid) from public, anon, authenticated;
grant execute on function public.grant_bonus_account(uuid) to service_role;
