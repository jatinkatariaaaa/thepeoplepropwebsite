-- The owner's own codes (owner's request, 2026-12-10): FREE4ALL and BHADU100 are 100% off and were meant
-- only for the owner, but anyone who knew them could use them. A code marked admins_only works only for an
-- account with admin access (admin_roles, or profiles.is_admin); checkout refuses it for everyone else as
-- an unknown code.
--
-- Additive: one column, and the flag set on the two codes.
-- Rollback: supabase/rollbacks/20261210170754_coupon_admins_only.down.sql

alter table public.tpp_coupons
  add column if not exists admins_only boolean not null default false;

comment on column public.tpp_coupons.admins_only is
  'When true, only accounts with admin access can use the code.';

update public.tpp_coupons set admins_only = true where code in ('FREE4ALL', 'BHADU100');
