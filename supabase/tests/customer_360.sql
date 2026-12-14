-- Use a populated staging database with at least 25 profiles and one trading account.
-- Transaction-only fixture. No contact information leaves the database.
begin;
set local role service_role;
do $$
declare
 who uuid := (select user_id from public.trading_accounts where user_id is not null limit 1);
 other_id uuid := (select id from public.profiles where id<>who limit 1);
 sample uuid := gen_random_uuid();
 notes uuid := gen_random_uuid();
 v jsonb;
 s jsonb;
 f jsonb;
begin
 if has_table_privilege('authenticated','public.customer_case_notes','SELECT,INSERT,UPDATE,DELETE') or
 has_function_privilege('anon','public.customer_360_directory(text,text,text,integer)','execute') or
 has_function_privilege('authenticated','public.customer_360_profile(text,uuid)','execute') then raise exception 'unexpected client privileges'; end if;
 if public.customer_360_profile('marketing',who) is not null then raise exception 'bad scope'; end if;
 v:=public.customer_360_directory('super_admin','','all',1);
 if jsonb_array_length(v->'rows')<>25 or (v->>'total')::integer<>(select count(*) from public.profiles) then raise exception 'pagination failed'; end if;
 if (public.customer_360_directory('support',who::text,'all',1)->'rows'->0->>'id')::uuid<>who then raise exception 'id search'; end if;
 if not exists (select 1 from jsonb_array_elements(public.customer_360_directory('support',(select account_number from public.trading_accounts where user_id=who limit 1),'all',1)->'rows') a where a->>'id'=who::text) then raise exception 'account lookup'; end if;
 insert into public.customer_case_notes(id,customer_id,author_id,team,body,due_on)
 values (notes,who,sample,'support','Rollback test',(now() at time zone 'Asia/Kolkata')::date);
 s:=public.customer_360_profile('support',who);
 f:=public.customer_360_profile('finance',who);
 if not ((s->'notes') @> jsonb_build_array(jsonb_build_object('id',notes)))
    or (f->'notes') @> jsonb_build_array(jsonb_build_object('id',notes))
    or (public.customer_360_profile('support',other_id)->'notes') @> jsonb_build_array(jsonb_build_object('id',notes)) then raise exception 'note leak'; end if;
 if s->>'orders' is not null or s->>'paid' is not null or s->>'affiliate' is not null or s->>'payouts' is not null or f->>'tickets' is not null or f->>'accounts' is not null then raise exception 'incorrect scope'; end if;
 if jsonb_array_length(s->'accounts')<>(select count(*) from public.trading_accounts where user_id=who) then raise exception 'lost trading accounts'; end if;
 if s::text ~ '"(password|front_image_url|back_image_url|document_number|selfie_image_url|crypto_address|payment_details)"' then raise exception 'restricted fields'; end if;
 if (public.customer_360_directory('super_admin',who::text,'due',1)->>'total')::int<>1 then raise exception 'due queue'; end if;
 update public.customer_case_notes set completed_at=now(),completed_by=sample where id=notes and customer_id=who and completed_at is null;
 if not exists (select 1 from public.customer_case_notes where id=notes and completed_at is not null and completed_by=sample) then raise exception 'completion'; end if;
end; $$;
select public.customer_360_directory('super_admin','','all',1)->'counts' as summary;
rollback;
