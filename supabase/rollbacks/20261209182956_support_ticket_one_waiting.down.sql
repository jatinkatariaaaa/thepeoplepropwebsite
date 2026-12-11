-- Rollback of supabase/migrations/20261209182956_support_ticket_one_waiting.sql: traders can open any number of
-- tickets again. Nothing else changes; no data is touched.

drop trigger if exists trg_support_ticket_before_insert on public.support_tickets;
drop function if exists private.support_ticket_before_insert();
