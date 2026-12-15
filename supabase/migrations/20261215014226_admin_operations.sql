-- Service-only reporting and control plane. Presence is an expiring hint, never an authorization input.
set local lock_timeout = '2s';
create table public.ops_windows (
  id uuid primary key, scope text not null check(scope in ('checkout','trading','both','instrument')),
  symbol text, reason text not null check(char_length(btrim(reason)) between 5 and 180),
  starts_at timestamptz not null, ends_at timestamptz not null, created_by uuid not null,
  cancelled_at timestamptz, cancelled_by uuid, notice_id uuid,
  check ((scope='instrument')=(symbol is not null)),
  check (ends_at>starts_at and ends_at<=starts_at+interval '48 hours')
);
create index ops_window_expiry on public.ops_windows(ends_at) where cancelled_at is null;
create unlogged table public.ops_presence (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  seen_at timestamptz not null
);
create table public.ops_costs (
  id uuid primary key, incurred_on date not null, reason text not null check(char_length(btrim(reason)) between 3 and 100),
  amount numeric(12,2) not null check(amount>0 and amount<1000000000),
  created_by uuid not null, created_at timestamptz not null default now(), voided_at timestamptz, voided_by uuid
);
alter table public.ops_windows enable row level security;
alter table public.ops_presence enable row level security;
alter table public.ops_costs enable row level security;
revoke all on public.ops_windows,public.ops_presence,public.ops_costs from public,anon,authenticated;
grant select,insert,update on public.ops_windows,public.ops_costs to service_role;
grant select on public.ops_presence to service_role;
create policy ops_windows_server_only on public.ops_windows as restrictive for all to anon,authenticated using(false) with check(false);
create policy ops_costs_server_only on public.ops_costs as restrictive for all to anon,authenticated using(false) with check(false);
create policy ops_presence_server_only on public.ops_presence as restrictive for all to anon,authenticated using(false) with check(false);

-- Include the separate KYC/payment log. Never project its document or gateway payloads.
create view public.ops_history with (security_invoker=true) as
select id,admin_id,admin_email,action,entity_type,entity_id,old_value,new_value,ip_address,user_agent,created_at
from public.audit_logs
union all
select id,admin_id,admin_email,action,entity_type,entity_id,
  jsonb_strip_nulls(jsonb_build_object('status',old_value->>'status')),
  jsonb_strip_nulls(jsonb_build_object('status',new_value->>'status')),
  ip_address,user_agent,created_at
from public.payment_activity_logs;
revoke all on public.ops_history from public,anon,authenticated,service_role;
grant select on public.ops_history to service_role;

create function public.ops_business(p_days int) returns jsonb language sql stable security invoker set search_path='' as $$
with bounds as (
  select (now() at time zone 'Asia/Kolkata')::date - (case when p_days in (1,7,30,90) then p_days else 30 end - 1) as first_day
), period as (
  select first_day, first_day::timestamp at time zone 'Asia/Kolkata' as since from bounds
), purchases as (
  select p.*,coalesce(p.paid_at,p.created_at) as event_at
  from public.purchases p,period where p.payment_status='paid' and coalesce(p.paid_at,p.created_at) between since and now()
), sales as (
  select * from purchases where price_amount>0 and payment_method is distinct from 'referral_reward'
), buyers as (
  select distinct user_id from sales
), cohort as (
  select count(*) signups,count(b.user_id) converted from public.profiles u
  left join buyers b on b.user_id=u.id cross join period where u.created_at between since and now()
), payouts as (
  select p.amount,coalesce(p.processed_at,p.created_at) as event_at from public.payouts p,period
  where p.status='paid' and coalesce(p.processed_at,p.created_at) between since and now()
), costs as (
  select c.id,c.reason,c.incurred_on,c.amount from public.ops_costs c,period
  where c.voided_at is null and c.incurred_on>=first_day
), totals as (
  select coalesce((select sum(price_amount) from sales),0) revenue,
    coalesce((select sum(amount) from payouts),0) paid_out,
    coalesce((select sum(amount) from costs),0) expenses,
    coalesce((select sum(e.amount) from public.affiliate_earnings e join sales s on s.id=coalesce(e.partner_sale_id,e.purchase_id)
      where e.status::text in ('pending','paid','approved','confirmed')),0) commissions,
    coalesce((select sum(refund_amount) from sales where refund_status='refunded'
      and refund_reason is distinct from 'Refunded with first payout'),0) refunds
), by_day as (
  select (event_at at time zone 'Asia/Kolkata')::date as day,sum(income) revenue,sum(outflow) paid_out from (
    select event_at,price_amount income,0 outflow from sales union all select event_at,0,amount from payouts
  ) e group by 1
)
select to_jsonb(totals)||to_jsonb(cohort)||jsonb_build_object(
  'at',now(),'profit',revenue-paid_out-expenses-commissions-refunds,
  'sales',(select count(*) from sales),'buyers',(select count(*) from buyers),
  'free',(select count(*) from purchases where price_amount=0),
  'payouts',(select count(*) from payouts),
  'costs',coalesce((select jsonb_agg(c order by incurred_on desc,id) from costs c),'[]'),
  'programs',coalesce((select jsonb_agg(g order by g.revenue desc) from (
    select coalesce(program_key,'Other') as program,count(*) sales,sum(price_amount) revenue from sales group by 1
  ) g),'[]'),
  'days',(select jsonb_agg(jsonb_build_object('day',first_day+i,'income',coalesce(d.revenue,0),'out',coalesce(d.paid_out,0)) order by i)
    from generate_series(0,(now() at time zone 'Asia/Kolkata')::date-first_day) i left join by_day d on d.day=first_day+i)
) from totals,cohort,period
$$;

create function public.ops_traders() returns jsonb language sql stable security invoker set search_path='' as $$
with trades as (
  select p.account_id,jsonb_agg(jsonb_build_object('symbol',p.symbol,'side',p.direction,'lots',p.volume,
    'price',p.open_price,'sl',p.stop_loss,'tp',p.take_profit,'quote',q.updated_at) order by p.open_time) as positions
  from public.positions p left join public.prices q on q.symbol=p.symbol group by p.account_id
), pending as (
  select account_id,jsonb_agg(jsonb_build_object('symbol',symbol,'side',direction,'lots',volume,'kind',kind,
    'price',trigger_price) order by created_at) as orders from public.orders where status='working' group by 1
), monitored as (
  select a.id,a.user_id,coalesce(nullif(u.display_name,''),u.email,'Unknown trader') as name,u.email,
    coalesce(t.account_number::text,a.label,a.id::text) as account,a.phase,a.status,a.updated_at,
    case when tr.positions is not null then round(a.equity-a.balance,2) else 0 end as floating,
    h.seen_at, coalesce(tr.positions,'[]') as positions,coalesce(o.orders,'[]') as orders
  from public.accounts a join public.profiles u on u.id=a.user_id
  left join public.trading_accounts t on t.id=a.business_account_id and t.user_id=a.user_id
  left join public.ops_presence h on h.account_id=a.id and h.seen_at>now()-interval '90 seconds'
  left join trades tr on tr.account_id=a.id left join pending o on o.account_id=a.id
  where h.seen_at is not null or (a.status in ('active','funded') and (tr.positions is not null or o.orders is not null))
)
select jsonb_build_object('at',now(),'rows',coalesce(jsonb_agg(m order by jsonb_array_length(m.positions) desc,m.seen_at desc nulls last,m.id),'[]')) from monitored m
$$;

-- Only the owner of an account can refresh its timestamp. Clock and user ID are never client input.
create function private.ops_heartbeat(p_account uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.accounts where id=p_account and user_id=auth.uid()) then
    raise insufficient_privilege;
  end if;
  insert into public.ops_presence as s values (p_account,now()) on conflict(account_id) do update set seen_at=now()
    where s.seen_at<now()-interval '25 seconds';
  return (select coalesce(jsonb_agg(jsonb_build_object('symbol',symbol,'starts',starts_at,'ends',ends_at,
      'active',starts_at<=now(),'reason',reason) order by starts_at),'[]') from public.ops_windows
    where cancelled_at is null and ends_at>now() and starts_at<=now()+interval '24 hours' and scope<>'checkout');
end $$;
revoke all on function private.ops_heartbeat(uuid) from public,anon;
grant execute on function private.ops_heartbeat(uuid) to authenticated;
create function public.ops_terminal(p_account uuid) returns jsonb language sql security invoker set search_path='' as $$
  select private.ops_heartbeat(p_account)
$$;
revoke all on function public.ops_terminal(uuid) from public,anon;
grant execute on function public.ops_terminal(uuid) to authenticated;

create function public.ops_change(p_actor uuid,p_id uuid,p_action text,p_reason text default null,
  p_scope text default null,p_symbol text default null,p_start timestamptz default null,
  p_end timestamptz default null,p_amount numeric default null,p_date date default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
  actor_email text;
  w public.ops_windows;
  c public.ops_costs;
  notice uuid;
  description text;
  previous jsonb;
  current_value jsonb;
  module text;
begin
  select u.email into actor_email from public.profiles u join public.admin_roles r on r.user_id=u.id
    where u.id=p_actor and r.role='super_admin';
  if actor_email is null or p_id is null then raise insufficient_privilege; end if;
  if p_action in ('schedule','pause') then
    perform pg_advisory_xact_lock(4107283);
    if p_action='pause' then
      if p_scope is distinct from 'instrument' or p_symbol is null or
        p_symbol not in ('BTC/USD','ETH/USD','XAUUSD','EURUSD','GBPUSD','USDJPY','USDCHF','AUDUSD','USDCAD','NZDUSD',
          'EURGBP','EURJPY','GBPJPY','EURCHF','AUDJPY','CHFJPY','EURAUD','GBPAUD','USDSGD','USDMXN','USDZAR') then
        raise exception 'Invalid instrument'; end if;
      p_start:=now();
      if p_end is null or p_end<now()+interval '1 minute' or p_end>now()+interval '24 hours' then
        raise exception 'Invalid pause duration'; end if;
    else
      if p_scope not in ('trading','checkout','both') or p_symbol is not null or p_start<now()+interval '24 hours'
         or p_start>now()+interval '180 days' or p_end<=p_start or p_end>p_start+interval '48 hours' then
        raise exception 'Invalid maintenance window'; end if;
    end if;
    if exists(select 1 from public.ops_windows x where x.cancelled_at is null and x.starts_at<p_end and x.ends_at>p_start
       and ((p_scope='instrument' and x.symbol=p_symbol) or (p_scope<>'instrument' and x.scope<>'instrument'))) then
      raise exception 'Overlapping window'; end if;
    if p_action='schedule' then
      description:=to_char(p_start at time zone 'Asia/Kolkata','DD Mon YYYY HH24:MI')||' – '||
        to_char(p_end at time zone 'Asia/Kolkata','DD Mon YYYY HH24:MI')||' IST. '||
        case when p_scope in ('checkout','both') then 'Checkout will pause. ' else '' end||
        case when p_scope in ('trading','both') then 'New trades and pending fills will pause. Exits and risk checks stay available. ' else '' end||
        btrim(p_reason);
      insert into public.broadcasts(title,body,created_by,status,published_at,starts_at,expires_at,audience,pinned,show_banner,show_popup)
        values ('Scheduled maintenance',description,p_actor,'published',now(),p_start-interval '24 hours',p_end,'all',true,true,true)
        returning id into notice;
    end if;
    insert into public.ops_windows(id,scope,symbol,reason,starts_at,ends_at,created_by,notice_id)
      values(p_id,p_scope,p_symbol,btrim(p_reason),p_start,p_end,p_actor,notice) returning * into w;
  elsif p_action='cancel' then
    select * into w from public.ops_windows where id=p_id and cancelled_at is null and ends_at>now() for update;
    if not found then raise exception 'Window no longer active'; end if;
    previous:=to_jsonb(w);
    update public.ops_windows set cancelled_at=now(),cancelled_by=p_actor where id=p_id returning * into w;
    if w.notice_id is not null then
      update public.broadcasts set status='archived',updated_at=now(),revision=revision+1 where id=w.notice_id and status='published';
      if now()>=w.starts_at-interval '24 hours' then
        insert into public.broadcasts(title,body,created_by,status,published_at,expires_at,audience,show_banner)
          values ('Maintenance update','The maintenance window starting '||
          to_char(w.starts_at at time zone 'Asia/Kolkata','DD Mon YYYY HH24:MI')||' IST has been cancelled or ended early.',
          p_actor,'published',now(),now()+interval '6 hours','all',true);
      end if;
    end if;
  elsif p_action='record_cost' then
    if p_date>(now() at time zone 'Asia/Kolkata')::date or p_amount<>round(p_amount,2) then raise exception 'Invalid expense'; end if;
    insert into public.ops_costs(id,incurred_on,reason,amount,created_by) values(p_id,p_date,btrim(p_reason),p_amount,p_actor) returning * into c;
  elsif p_action='void_cost' then
    select * into c from public.ops_costs where id=p_id and voided_at is null for update;
    if not found then raise exception 'Cost already voided'; end if;
    previous:=to_jsonb(c);
    update public.ops_costs set voided_at=now(),voided_by=p_actor where id=p_id returning * into c;
  else raise exception 'Invalid operation';
  end if;
  if w.id is not null then
    module:=case when w.scope='instrument' then 'instrument_pause' else 'maintenance' end;
    current_value:=to_jsonb(w);
  else module:='business_cost'; current_value:=to_jsonb(c); end if;
  insert into public.audit_logs(admin_id,admin_email,action,entity_type,entity_id,old_value,new_value)
    values(p_actor,actor_email,p_action,module,p_id::text,previous,current_value);
end $$;
revoke all on function public.ops_change(uuid,uuid,text,text,text,text,timestamptz,timestamptz,numeric,date),
  public.ops_business(int),public.ops_traders() from public,anon,authenticated;
grant execute on function public.ops_change(uuid,uuid,text,text,text,text,timestamptz,timestamptz,numeric,date),
  public.ops_business(int),public.ops_traders() to service_role;

-- Append an audit event for a team follow-up without leaking note text.
create function private.ops_case_event() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=case when tg_op='INSERT' then new.author_id else new.completed_by end;
  insert into public.audit_logs(admin_id,admin_email,action,entity_type,entity_id,new_value)
    select actor,u.email,case when tg_op='INSERT' then 'note_added' else 'follow_up_completed' end,
      'customer_360',new.customer_id::text,jsonb_build_object('team',new.team,'due',new.due_on,'note_id',new.id)
      from public.profiles u where u.id=actor;
  return new;
end $$;
revoke all on function private.ops_case_event() from public,anon,authenticated;
create trigger ops_case_history after insert or update of completed_at on public.customer_case_notes
  for each row execute function private.ops_case_event();

-- Same gate for new market entries, queued orders and worker fills. No changes to exits, stops or risk ticks.
create function private.ops_paused(p_symbol text) returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select 1 from public.ops_windows where cancelled_at is null and starts_at<=statement_timestamp()
    and ends_at>statement_timestamp() and (scope in ('both','trading') or symbol=upper(btrim(p_symbol))))
$$;
revoke all on function private.ops_paused(text) from public,anon,authenticated;
create function private.ops_entry_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if private.ops_paused(new.symbol) then
    raise exception 'New entries temporarily paused for %. Closing positions and cancelling orders remain available.',new.symbol;
  end if;
  return new;
end $$;
revoke all on function private.ops_entry_guard() from public,anon,authenticated;
-- Preserve the deployed signature, owner, grants and worker locking. An already-working order stays working.
do $patch$
declare
  def text:=pg_get_functiondef('public.fill_order(uuid,numeric,numeric,smallint,numeric,numeric)'::regprocedure);
  marker text:='if ord.status <> ''working'' then return null; end if;';
begin
  if strpos(def,marker)=0 or strpos(def,'ops_paused')>0 then raise exception 'Review fill_order before installing'; end if;
  execute replace(def,marker,marker||' if private.ops_paused(ord.symbol) then return null; end if;');
end $patch$;
create trigger ops_guard_orders before insert on public.orders for each row execute function private.ops_entry_guard();
create trigger ops_guard_positions before insert on public.positions for each row execute function private.ops_entry_guard();
