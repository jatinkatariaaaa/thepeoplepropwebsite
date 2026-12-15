-- A ticket being opened is not proof that each reply was on screen.
set local lock_timeout='2s';
alter table public.ticket_messages add column trader_read_at timestamptz;
create function private.clear_support_receipt() returns trigger
language plpgsql set search_path='' as $fn$
begin
  new.trader_read_at := null;
  return new;
end $fn$;
revoke all on function private.clear_support_receipt() from public,anon,authenticated;
create trigger clear_support_receipt before insert or update of message,ticket_id,sender_role
  on public.ticket_messages for each row execute function private.clear_support_receipt();

create function private.read_support_replies(p_ticket uuid,p_ids uuid[]) returns boolean
language plpgsql security definer set search_path='' as $fn$
declare
  reader uuid := auth.uid();
  t public.support_tickets;
  seen timestamptz := clock_timestamp();
begin
  if reader is null or coalesce(cardinality(p_ids),0) not between 1 and 50 then return false; end if;
  select * into t from public.support_tickets where id=p_ticket and user_id=reader for update;
  if not found then return false; end if;
  update public.ticket_messages set trader_read_at=seen
    where ticket_id=p_ticket and id=any(p_ids) and sender_role='admin' and trader_read_at is null;
  -- Clear the ticket badge only when the current latest reply has actually been seen.
  if t.user_unread and t.last_sender='admin' and exists(
    select 1 from public.ticket_messages where ticket_id=p_ticket and id=any(p_ids)
    and sender_role='admin' and created_at=t.last_message_at and trader_read_at is not null
  ) then
    update public.support_tickets set user_seen_at=clock_timestamp() where id=p_ticket and user_id=reader;
    return true;
  end if;
  return not coalesce(t.user_unread,false);
end $fn$;
revoke all on function private.read_support_replies(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.read_support_replies(uuid,uuid[]) to authenticated;
create function public.read_support_replies(p_ticket uuid,p_ids uuid[]) returns boolean
language sql security invoker set search_path='' as $fn$
  select private.read_support_replies(p_ticket,p_ids)
$fn$;
revoke all on function public.read_support_replies(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.read_support_replies(uuid,uuid[]) to authenticated;
