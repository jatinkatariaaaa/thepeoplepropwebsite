-- New checkouts store an included reset as free-retry-included. Existing
-- purchases keep their recorded Free Retry add-on and legacy day-one benefit.
create or replace function private.trading_account_after_breach()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_min_size numeric := private.setting_num('free_reset_min_size', 50000);
  v_window_h numeric := private.setting_num('free_reset_window_hours', 24);
  v_claim_h numeric := private.setting_num('free_reset_claim_hours', 72);
  v_first_trade timestamptz;
  v_hours numeric;
  v_group uuid := coalesce(new.phase_group_id, new.id);
  v_kind text;
  v_addons jsonb;
  v_order_size numeric;
  v_order_kind text;
  v_payment_status text;
  v_included boolean;
  v_paid_retry boolean;
begin
  if new.status <> 'breached' or old.status = 'breached' then return new; end if;
  if new.user_id is null then return new; end if;
  if not exists (select 1 from public.profiles p where p.id = new.user_id) then return new; end if;

  insert into public.user_notifications (user_id, type, title, body, link)
  values (new.user_id, 'account_breached', 'Account breached',
          coalesce(new.breach_reason, 'A loss limit was reached on account ' || new.login || '.'),
          '/dashboard/account/' || new.id);

  select p.addons, p.account_size, p.kind, p.payment_status
    into v_addons, v_order_size, v_order_kind, v_payment_status
    from public.trading_accounts r
    join public.purchases p on p.id = r.purchase_id
   where r.id = v_group and p.user_id = new.user_id;

  v_order_size := coalesce(v_order_size, new.starting_balance, 0);
  v_included := coalesce(v_addons ? 'free-retry-included', false);
  v_paid_retry := coalesce(v_addons ? 'free-retry', false);

  if v_included then
    if v_order_size <= 0 or v_order_size = 5000 or v_order_kind is distinct from 'challenge'
       or v_payment_status is distinct from 'paid' or new.reset_of_account_id is not null then
      return new;
    end if;

    -- A purchase gets one automatic offer across every account in its phase group.
    perform pg_advisory_xact_lock(hashtextextended(v_group::text, 20261203));
    if exists (select 1 from public.account_resets r where r.user_id = new.user_id and r.phase_group_id = v_group and r.kind in ('paid', 'free_24h')) then
      return new;
    end if;

    if new.phase <> 'funded' or new.program_key = 'instant' then
      v_kind := 'paid';
    end if;
  elsif v_order_size = 5000 and v_paid_retry then
    perform pg_advisory_xact_lock(hashtextextended(v_group::text, 20261203));
  end if;

  if new.terminal_account_id is not null then
    select min(t.open_time) into v_first_trade from public.trades t where t.account_id = new.terminal_account_id;
  end if;
  v_hours := extract(epoch from (now() - coalesce(v_first_trade, new.created_at))) / 3600.0;

  -- The legacy early-breach benefit still covers qualifying accounts and
  -- remains an alternative way to use an unclaimed included reset.
  if v_kind is null and v_order_size <> 5000 and private.setting_bool('free_reset_enabled', true)
     and coalesce(new.starting_balance, 0) >= v_min_size
     and new.reset_of_account_id is null and v_hours <= v_window_h
     and not exists (select 1 from public.account_resets r where r.user_id = new.user_id and r.phase_group_id = v_group and r.kind = 'free_24h') then
    v_kind := 'free_24h';
  end if;

  -- Uphold existing evaluation add-ons. A $5K Instant reset is available
  -- when it was purchased with the Instant account.
  if v_kind is null and v_paid_retry
     and (new.phase <> 'funded' or (new.program_key = 'instant' and v_order_size = 5000 and v_payment_status = 'paid'))
     and not exists (select 1 from public.account_resets r where r.user_id = new.user_id and r.phase_group_id = v_group and r.kind = 'paid') then
    v_kind := 'paid';
  end if;

  if v_kind is null then return new; end if;

  insert into public.account_resets (user_id, source_account_id, phase_group_id, kind, status, failed_after_hours, eligible_until)
  values (new.user_id, new.id, v_group, v_kind, 'eligible', round(v_hours, 2), now() + make_interval(hours => v_claim_h::int))
  on conflict (source_account_id) do nothing;

  if found then
    insert into public.user_notifications (user_id, type, title, body, link)
    values (new.user_id, 'free_reset', 'Account reset available',
            'Restart this account at no additional cost. Claim it within ' || v_claim_h::int || ' hours.',
            '/dashboard/account/' || new.id);
  end if;
  return new;
exception when others then
  raise warning 'trading_account_after_breach failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;
