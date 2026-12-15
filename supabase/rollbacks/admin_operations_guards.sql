-- Revert both app deployments first. This preserves the audit trail, costs, and window history.
-- Cancel future maintenance through the UI beforehand. Never silently resume an active pause.
begin;
set local lock_timeout='2s';
do $rollback$
declare
  def text:=pg_get_functiondef('public.fill_order(uuid,numeric,numeric,smallint,numeric,numeric)'::regprocedure);
  guard text:=' if private.ops_paused(ord.symbol) then return null; end if;';
begin
  perform pg_advisory_xact_lock(4107283);
  if exists(select 1 from public.ops_windows where cancelled_at is null and ends_at>now()) then
    raise exception 'End or cancel all active and scheduled restrictions before rollback';
  end if;
  if strpos(def,guard)=0 then raise exception 'Unexpected fill_order revision. Review before rollback'; end if;
  execute replace(def,guard,'');
end $rollback$;
drop trigger ops_guard_orders on public.orders;
drop trigger ops_guard_positions on public.positions;
drop trigger ops_case_history on public.customer_case_notes;
revoke execute on function public.ops_change(uuid,uuid,text,text,text,text,timestamptz,timestamptz,numeric,date) from service_role;
revoke execute on function public.ops_terminal(uuid),private.ops_heartbeat(uuid) from authenticated;
commit;
