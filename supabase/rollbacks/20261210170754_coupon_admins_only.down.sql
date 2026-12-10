-- Rollback for supabase/migrations/20261210170754_coupon_admins_only.sql
-- Admins-only codes are switched off BEFORE the column is dropped: without it they would become codes anyone
-- could use. Switch one back on in the admin panel only if it should be public.

update public.tpp_coupons set is_active = false where admins_only;

alter table public.tpp_coupons drop column if exists admins_only;
