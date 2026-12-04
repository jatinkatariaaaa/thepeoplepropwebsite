-- The existing payout API treats zero as a disabled limit. Clear the legacy
-- policy on shared rule templates for current accounts and future purchases.
update public.trading_rules
   set consistency_pct = 0
 where consistency_pct <> 0;

update public.tpp_programs
   set consistency_rule = null
 where consistency_rule is not null;

update public.tpp_faqs
   set is_active = false
 where is_active
   and lower(trim(question)) in ('what is the consistency rule?', 'what is the 25% consistency rule?');

update public.tpp_faqs
   set answer = replace(answer, 'such as consistency or the news window', 'such as the news window')
 where lower(trim(question)) = 'what breaches an account?'
   and answer like '%such as consistency or the news window%';
