-- Roll back the web app first. Preserve recorded plans and revoke shared links.
begin;
set local lock_timeout='2s';
drop function public.trader_metrics(uuid,uuid,date);
drop trigger capture_closed_plan on public.trades;
drop trigger capture_position_plan on public.positions;
drop function private.capture_plan(),private.closed_plan();
revoke all on public.performance_links from service_role;
update public.performance_links set token=gen_random_uuid();
commit;
