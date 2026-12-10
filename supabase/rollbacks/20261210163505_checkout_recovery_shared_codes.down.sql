-- Rollback for supabase/migrations/20261210163505_checkout_recovery_shared_codes.sql AND
-- supabase/migrations/20261210041333_checkout_recovery.sql: removes the whole checkout recovery feature.
-- Run the website's previous release first (it doesn't read the new columns or call the new functions).
-- TPP50 and TPPBOGO are deleted, and any personal or buy-one-get-one codes switched off, BEFORE the columns that limit
-- them are dropped: without those columns they would become codes anyone could use. Orders already made
-- (including free 'bogo' orders and their accounts) are kept as they are.

select cron.unschedule(jobid) from cron.job where jobname = 'tpp-checkout-recovery';

drop function if exists public.checkout_recovery_code_ok(uuid, text, text, numeric);
drop function if exists public.grant_bonus_account(uuid);
drop function if exists public.my_checkout_offer();
drop function if exists private.sweep_checkout_recovery();

drop table if exists public.checkout_recovery;

delete from public.admin_settings
 where key in ('checkout_recovery_enabled', 'checkout_recovery_coupon_pct', 'checkout_recovery_since');

-- The shared codes (TPP50, TPPBOGO) go with the feature; orders keep their promo_code. Other codes it limited are
-- switched off.
delete from public.tpp_coupons where source = 'checkout_recovery' and user_id is null;
update public.tpp_coupons set is_active = false
 where user_id is not null or bonus_account or source = 'checkout_recovery';

drop index if exists public.purchases_pending_created_idx;
drop index if exists public.purchases_bonus_for_purchase_key;
alter table public.purchases drop column if exists bonus_for_purchase_id;

drop index if exists public.tpp_coupons_user_idx;
alter table public.tpp_coupons
  drop column if exists source,
  drop column if exists bonus_account,
  drop column if exists user_id;
