-- Abandoned checkout recovery (owner's request, 2026-12-10).
--
-- A trader who opens a NOWPayments invoice and leaves without paying gets, on the dashboard bell:
--   1 hour after the order:    a reminder that the order is waiting;
--   24 hours after the order:  a personal code, by default 50% off the fee of that program (capped at 50%),
--                              one use, only on their account, valid 48 hours;
--   when that code runs out:   buy one, get one free on the same program and size, one use, valid 72 hours.
--                              The free account takes the place of the account reset, so a buy-one-get-one
--                              order includes no reset (on either account).
-- It stops as soon as the trader pays for any order. Access orders are left out (the $5 start fee is all
-- that's due today). Instant orders get the reminder and the code, not the buy-one-get-one.
-- One sequence per trader per 30 days. Nothing is sent until admin_settings.checkout_recovery_enabled = true.
--
-- Additive: new columns, one table, three functions, three settings and one hourly pg_cron job.
-- Rollback: supabase/rollbacks/20261210041333_checkout_recovery.down.sql

-- 1. Codes that only one trader can use, and the buy-one-get-one kind.
alter table public.tpp_coupons
  add column if not exists user_id uuid references auth.users (id) on delete cascade,
  add column if not exists bonus_account boolean not null default false,
  add column if not exists source text;

comment on column public.tpp_coupons.user_id is
  'When set, only this trader can use the code.';
comment on column public.tpp_coupons.bonus_account is
  'Buy one, get one: paying an order with this code also issues a second account of the same program and size at no charge. The order includes no account reset.';
comment on column public.tpp_coupons.source is
  'What created the code, e.g. checkout_recovery. Null for codes made in the admin panel.';

create index if not exists tpp_coupons_user_idx on public.tpp_coupons (user_id) where user_id is not null;

-- 2. The free account's order points at the paid order it came with: one free account per paid order.
alter table public.purchases
  add column if not exists bonus_for_purchase_id uuid references public.purchases (id) on delete set null;

create unique index if not exists purchases_bonus_for_purchase_key
  on public.purchases (bonus_for_purchase_id) where bonus_for_purchase_id is not null;
create index if not exists purchases_pending_created_idx
  on public.purchases (created_at) where payment_status = 'pending';

-- 3. One row per unpaid order the recovery steps follow. Only the service role and the functions below
--    touch it.
create table if not exists public.checkout_recovery (
  purchase_id uuid primary key references public.purchases (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  reminded_at timestamptz,
  coupon_id uuid references public.tpp_coupons (id) on delete set null,
  coupon_sent_at timestamptz,
  bogo_coupon_id uuid references public.tpp_coupons (id) on delete set null,
  bogo_sent_at timestamptz,
  closed_at timestamptz,
  closed_reason text check (closed_reason in ('paid', 'finished', 'ineligible'))
);

create index if not exists checkout_recovery_user_idx on public.checkout_recovery (user_id, created_at desc);
create index if not exists checkout_recovery_open_idx on public.checkout_recovery (created_at) where closed_at is null;

alter table public.checkout_recovery enable row level security;
revoke all on public.checkout_recovery from anon, authenticated;

-- 4. Settings. Off until the owner approves the messages. The code size is capped at 50% in the sweep.
--    checkout_recovery_since: only orders made at or after this time are followed (null = the last 7 days).
insert into public.admin_settings (key, value, category) values
  ('checkout_recovery_enabled', 'false'::jsonb, 'trading'),
  ('checkout_recovery_coupon_pct', '50'::jsonb, 'trading'),
  ('checkout_recovery_since', 'null'::jsonb, 'trading')
on conflict (key) do nothing;

-- 5. The hourly sweep.
create or replace function private.sweep_checkout_recovery()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_pct numeric;
  v_since timestamptz;
  v_row record;
  v_code text;
  v_coupon uuid;
  v_expires timestamptz;
  v_n integer;
  v_sent integer := 0;
begin
  select coalesce((s.value #>> '{}')::boolean, false) into v_enabled
    from public.admin_settings s where s.key = 'checkout_recovery_enabled';
  if not coalesce(v_enabled, false) then
    return 0;
  end if;
  select least(50, greatest(1, (s.value #>> '{}')::numeric)) into v_pct
    from public.admin_settings s where s.key = 'checkout_recovery_coupon_pct';
  v_pct := round(coalesce(v_pct, 50));
  select (s.value #>> '{}')::timestamptz into v_since
    from public.admin_settings s where s.key = 'checkout_recovery_since';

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

  -- Step 2: the personal code, a day after the order (and at least 23 hours after the reminder).
  for v_row in
    select r.purchase_id, r.user_id, p.program_key, p.account_size,
           coalesce(g.short_label, p.program_key) as label
      from public.checkout_recovery r
      join public.purchases p on p.id = r.purchase_id
      left join public.tpp_programs g on g.key = p.program_key
     where r.closed_at is null
       and r.reminded_at is not null
       and r.coupon_id is null
       and p.created_at <= now() - interval '24 hours'
       and r.reminded_at <= now() - interval '23 hours'
     order by r.created_at
     for update of r skip locked
  loop
    v_expires := date_trunc('minute', clock_timestamp()) + interval '48 hours';
    loop
      v_code := 'TPP' || v_pct::integer || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
      begin
        insert into public.tpp_coupons
          (code, discount_pct, max_uses, current_uses, expires_at, is_active, challenge_specific, user_id, source)
        values
          (v_code, v_pct, 1, 0, v_expires, true, v_row.program_key, v_row.user_id, 'checkout_recovery')
        returning id into v_coupon;
        exit;
      exception when unique_violation then
        null; -- the code is taken: draw another
      end;
    end loop;

    update public.checkout_recovery
       set coupon_id = v_coupon, coupon_sent_at = clock_timestamp()
     where purchase_id = v_row.purchase_id;

    insert into public.user_notifications (user_id, type, title, body, link)
    values (
      v_row.user_id,
      'checkout_offer',
      format('%s%% off your %s account', v_pct::integer, v_row.label),
      format('Your code %s takes %s%% off the fee of any %s account. It works once, only on your account, until %s.',
             v_code, v_pct::integer, v_row.label,
             to_char(v_expires at time zone 'UTC', 'FMDD Mon, HH24:MI "UTC"')),
      format('/dashboard/new-challenge?program=%s&size=%s&code=%s',
             v_row.program_key, to_char(v_row.account_size, 'FM999999999'), v_code));
    v_sent := v_sent + 1;
  end loop;

  -- Step 3: buy one, get one free, once the code has run out unused (1-Step, 2-Step and 3-Step only).
  for v_row in
    select r.purchase_id, r.user_id, p.program_key, p.account_size,
           coalesce(g.short_label, p.program_key) as label
      from public.checkout_recovery r
      join public.purchases p on p.id = r.purchase_id
      join public.tpp_coupons c on c.id = r.coupon_id
      left join public.tpp_programs g on g.key = p.program_key
     where r.closed_at is null
       and r.bogo_coupon_id is null
       and p.program_key in ('1-step', '2-step', '3-step')
       and c.expires_at <= now()
       and coalesce(c.current_uses, 0) < coalesce(c.max_uses, 1)
     order by r.created_at
     for update of r skip locked
  loop
    v_expires := date_trunc('minute', clock_timestamp()) + interval '72 hours';
    loop
      v_code := 'TPPBOGO-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
      begin
        insert into public.tpp_coupons
          (code, discount_pct, max_uses, current_uses, expires_at, is_active, eligible_accounts, user_id,
           bonus_account, source)
        values
          (v_code, 0, 1, 0, v_expires, true,
           jsonb_build_array(jsonb_build_object('programKey', v_row.program_key, 'accountSize', v_row.account_size::integer)),
           v_row.user_id, true, 'checkout_recovery')
        returning id into v_coupon;
        exit;
      exception when unique_violation then
        null;
      end;
    end loop;

    update public.checkout_recovery
       set bogo_coupon_id = v_coupon, bogo_sent_at = clock_timestamp()
     where purchase_id = v_row.purchase_id;

    insert into public.user_notifications (user_id, type, title, body, link)
    values (
      v_row.user_id,
      'checkout_offer',
      'Buy one, get one free',
      format('Pay for a %1$s %2$s account with code %3$s and get a second %1$s %2$s account free. The free account takes the place of the account reset. One use, until %4$s.',
             v_row.label,
             '$' || to_char(v_row.account_size / 1000, 'FM999999') || 'K',
             v_code,
             to_char(v_expires at time zone 'UTC', 'FMDD Mon, HH24:MI "UTC"')),
      format('/dashboard/new-challenge?program=%s&size=%s&code=%s',
             v_row.program_key, to_char(v_row.account_size, 'FM999999999'), v_code));
    v_sent := v_sent + 1;
  end loop;

  -- The last offer has run out.
  update public.checkout_recovery r
     set closed_at = clock_timestamp(), closed_reason = 'finished'
   where r.closed_at is null
     and (
       exists (select 1 from public.tpp_coupons c where c.id = r.bogo_coupon_id and c.expires_at <= now())
       or (r.bogo_coupon_id is null
           and exists (select 1 from public.tpp_coupons c where c.id = r.coupon_id and c.expires_at <= now())
           and not exists (select 1 from public.purchases p
                            where p.id = r.purchase_id and p.program_key in ('1-step', '2-step', '3-step'))));

  return v_sent;
end
$$;

revoke all on function private.sweep_checkout_recovery() from public, anon, authenticated;

-- 6. The trader's unpaid order and open offer, for the dashboard banner.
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
               'program_key', p.program_key, 'account_size', p.account_size, 'expires_at', c.expires_at)
        from public.checkout_recovery r
        join public.purchases p on p.id = r.purchase_id
        join public.tpp_coupons c on c.id = coalesce(r.bogo_coupon_id, r.coupon_id)
       where r.user_id = me.id
         and r.closed_at is null
         and c.is_active
         and c.expires_at > now()
         and coalesce(c.current_uses, 0) < coalesce(c.max_uses, 1)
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

-- 7. Buy one, get one: after the order paid with a buy-one-get-one code is settled, the free account's
--    order. Price 0 (so no commission), the listed fee shown as the discount, no add-ons (no reset).
--    Safe to call again: returns the free order that already exists. Null when nothing is due.
create or replace function public.grant_bonus_account(p_purchase_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  paid public.purchases%rowtype;
  coupon public.tpp_coupons%rowtype;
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

-- 8. Every hour at :07. While checkout_recovery_enabled is false it reads one settings row and stops.
select cron.schedule('tpp-checkout-recovery', '7 * * * *', $cron$select private.sweep_checkout_recovery()$cron$);
