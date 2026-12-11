-- One waiting ticket per trader.
--
-- A trader who already has a ticket waiting for our reply (open or in progress, and the trader wrote last) cannot
-- open another one: they add to the waiting ticket instead. Replies on existing tickets are not limited, and once the
-- team answers, the trader can open a new ticket again.
--
-- Only a trader opening their own ticket is checked (auth.uid() = user_id, the Support page's RLS insert). The admin
-- desk (service role), SQL and anything else without a signed-in trader pass through unchanged.
--
-- The Support page shows the error message as it is, so the wording below is what the trader reads.
-- Rollback: supabase/rollbacks/20261209182956_support_ticket_one_waiting.down.sql

create or replace function private.support_ticket_before_insert()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subject text;
begin
  if v_uid is null or new.user_id is distinct from v_uid then
    return new;
  end if;

  select t.subject into v_subject
    from public.support_tickets t
   where t.user_id = v_uid
     and t.status in ('open', 'in_progress')
     and t.last_sender = 'user'
   order by t.last_message_at desc nulls last
   limit 1;

  if found then
    raise exception using
      errcode = 'P0001',
      message = format(
        'You already have a ticket waiting for our reply: "%s". Please add your message to that ticket instead of opening a new one.',
        v_subject),
      hint = 'support_ticket_waiting';
  end if;

  return new;
end;
$$;

revoke all on function private.support_ticket_before_insert() from public, anon, authenticated;

drop trigger if exists trg_support_ticket_before_insert on public.support_tickets;
create trigger trg_support_ticket_before_insert
  before insert on public.support_tickets
  for each row execute function private.support_ticket_before_insert();
