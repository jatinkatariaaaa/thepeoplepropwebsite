-- Run in a single transaction in staging with the migration installed. Never commit fixtures.
begin;
update public.infrastructure_probe set sampled_at=now(),checks=jsonb_build_object('synthetic',jsonb_build_object('label','Test only','state','critical','detail','Rollback test'));
select private.evaluate_infrastructure();
do $$begin if exists(select from public.infrastructure_incidents where component='synthetic') then raise exception 'early alert';end if;end$$;
update public.infrastructure_probe set sampled_at=now()+interval '1 second';
select private.evaluate_infrastructure();
update public.infrastructure_probe set sampled_at=now()+interval '2 seconds';
select private.evaluate_infrastructure();
update public.infrastructure_probe set sampled_at=now()+interval '3 seconds',checks=jsonb_set(checks,'{synthetic,state}','"ok"'::jsonb);
select private.evaluate_infrastructure();
do $$begin if not exists(select from public.infrastructure_incidents where component='synthetic' and resolved_at is null) then raise exception 'premature recovery or missing alert';end if;end$$;
update public.infrastructure_probe set sampled_at=now()+interval '4 seconds';
select private.evaluate_infrastructure();
update public.infrastructure_probe set sampled_at=now()-interval '5 minutes';
select private.evaluate_infrastructure();
select private.evaluate_infrastructure();
select i.component,count(n.id) as alerts, bool_or(i.resolved_at is not null) as recovered from public.infrastructure_incidents i left join public.admin_notifications n on n.entity_id=i.id::text where i.component in ('synthetic','monitor') group by 1;
rollback;
