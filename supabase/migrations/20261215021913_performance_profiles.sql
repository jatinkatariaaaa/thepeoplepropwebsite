-- Capture the first valid two-sided plan before stops move. Never infer historical plans.
set local lock_timeout='2s';
alter table public.positions add column planned_rr numeric;
alter table public.trades add column planned_rr numeric;
create function private.capture_plan() returns trigger language plpgsql set search_path='' as $plan$
begin
  new.planned_rr:=case when tg_op='UPDATE' then old.planned_rr end;
  if new.planned_rr is null and new.take_profit>0 and new.stop_loss>0 and
     ((new.direction='buy' and new.stop_loss<new.open_price and new.take_profit>new.open_price)
     or (new.direction='sell' and new.stop_loss>new.open_price and new.take_profit<new.open_price)) then
    new.planned_rr:=abs(new.take_profit-new.open_price)/nullif(abs(new.open_price-new.stop_loss),0);
  end if;
  return new;
end $plan$;
create trigger capture_position_plan before insert or update of stop_loss,take_profit,planned_rr on public.positions
 for each row execute function private.capture_plan();

-- Close RPCs insert before removing the position. A partial close retains the plan for subsequent portions.
create function private.closed_plan() returns trigger language plpgsql security definer set search_path='' as $plan$
begin
  new.planned_rr:=null;
  if new.is_demo is false then
    select case when count(*)=1 then max(p.planned_rr) end into new.planned_rr
    from public.positions p where p.account_id=new.account_id and p.symbol=new.symbol
      and p.open_time=new.open_time and p.direction=new.direction and p.open_price=new.open_price;
  end if;
  return new;
end $plan$;
create trigger capture_closed_plan before insert on public.trades for each row execute function private.closed_plan();
revoke all on function private.capture_plan(),private.closed_plan() from public,anon,authenticated;

-- An opt-in URL for one account. Service routes verify ownership, never return identities to viewers.
create table public.performance_links(
 account_id uuid primary key references public.accounts(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 token uuid unique not null default gen_random_uuid(),
 created_at timestamptz not null default now()
);
alter table public.performance_links enable row level security;
revoke all on public.performance_links from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.performance_links to service_role;
create policy performance_links_server on public.performance_links as restrictive for all to anon,authenticated using(false) with check(false);

create function public.trader_metrics(p_user uuid,p_account uuid,p_month date)
returns jsonb language sql stable security invoker set search_path='' as $$
with acct as (
 select a.*,public.account_trading_days(a.id) trading_days,
   public.needs_daily_reset(a.last_daily_reset_at,now()) reset_due,
   (select count(*) from public.positions p where p.account_id=a.id) open_count,
   (select count(*) from public.positions p where p.account_id=a.id and p.stop_loss is null) unprotected
 from public.accounts a where a.user_id=p_user and a.id=p_account
), closed as (
 select t.id,t.symbol,t.direction,t.net_pnl pnl,t.close_time,t.open_time,t.reason,
   ((t.close_time at time zone 'America/New_York')+interval '7 hours')::date as day,
   case when extract(hour from t.open_time at time zone 'UTC')<7 then 'Asia'
    when extract(hour from t.open_time at time zone 'UTC')<13 then 'London'
    when extract(hour from t.open_time at time zone 'UTC')<21 then 'New York' else 'Late' end as session,
   t.planned_rr as rr
 from acct a join public.trades t on t.account_id=a.id
 where t.is_demo=false and t.open_time>=coalesce(a.reset_at,'-infinity') and t.close_time<=now() and t.net_pnl is not null
), summary as (
 select count(*) as closed_count,count(*) filter(where pnl>0) wins,count(*) filter(where pnl<0) losses,
   round(coalesce(sum(pnl),0),2) net,round(avg(pnl),2) expectancy,
   round(sum(greatest(pnl,0))/nullif(abs(sum(least(pnl,0))),0),2) profit_factor,
   round(avg(rr),2) avg_rr,count(rr) rr_count,
   round(avg(pnl) filter(where pnl>0)/nullif(abs(avg(pnl) filter(where pnl<0)),0),2) payoff,
   round(avg(extract(epoch from close_time-open_time)/60),1) hold_minutes,
   count(distinct day) active_days
 from closed
), sessions as (
 select session,count(*) trades,sum(pnl) net from closed group by 1
), calendar as (
 select day,count(*) trades,sum(pnl) net from closed
 where day>=p_month and day<p_month+interval '1 month' group by 1
), symbols as (
 select symbol,count(*) trades,sum(pnl) net from closed group by 1 order by trades desc,symbol limit 8
)
select jsonb_build_object(
 'at',now(),'stats',to_jsonb(s),
 'account',jsonb_build_object('phase',a.phase,'status',a.status,'start',a.starting_balance,'equity',a.equity,
  'daily',a.daily_start_balance,'maxDaily',a.max_daily_drawdown,'maxLoss',a.max_overall_drawdown,
  'target',a.profit_target,'required',a.min_trading_days,'days',a.trading_days,'resetDue',a.reset_due,
  'open',a.open_count,'noStop',a.unprotected,'updated',a.updated_at),
 'sessions',coalesce((select jsonb_agg(x order by net desc,session) from sessions x),'[]'),
 'symbols',coalesce((select jsonb_agg(x) from symbols x),'[]'),
 'calendar',coalesce((select jsonb_agg(x order by day) from calendar x),'[]'),
 'recent',coalesce((select jsonb_agg(x order by close_time desc) from (
   select symbol,direction,pnl,session,reason,close_time,round(extract(epoch from close_time-open_time)/60,1) minutes
   from closed order by close_time desc limit 12) x),'[]')
) from acct a cross join summary s
$$;
revoke all on function public.trader_metrics(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.trader_metrics(uuid,uuid,date) to service_role;
