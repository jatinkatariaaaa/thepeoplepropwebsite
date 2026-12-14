-- Only keep the newest sample and state. Persist transitions, never ticks or trade data.
create table public.infrastructure_probe (
  id int primary key check (id = 1),
  sampled_at timestamptz not null,
  checks jsonb not null check (jsonb_typeof(checks) = 'object' and pg_column_size(checks) < 16384)
);
create table public.infrastructure_health (
  id int primary key check (id = 1),
  evaluated_at timestamptz not null default now(),
  sampled_at timestamptz,
  checks jsonb not null default '{}'
);
insert into public.infrastructure_health(id) values (1);

create table public.infrastructure_incidents (
  id uuid primary key default gen_random_uuid(),
  component text not null,
  label text not null,
  detail text not null,
  severity text not null check (severity in ('critical','warning')),
  opened_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index infrastructure_active on public.infrastructure_incidents(component) where resolved_at is null;
create index infrastructure_recent on public.infrastructure_incidents(opened_at desc);
alter table public.infrastructure_probe enable row level security;
alter table public.infrastructure_health enable row level security;
alter table public.infrastructure_incidents enable row level security;
revoke all on public.infrastructure_probe, public.infrastructure_health, public.infrastructure_incidents from public, anon, authenticated, service_role;
grant select,insert,update on public.infrastructure_probe to service_role;
grant select on public.infrastructure_health, public.infrastructure_incidents to service_role;

create function private.evaluate_infrastructure() returns void
language plpgsql security invoker set search_path = '' as $$
declare
  prior public.infrastructure_health%rowtype;
  sample public.infrastructure_probe%rowtype;
  snapshot jsonb;
  check_set jsonb := '{}';
  item jsonb;
  component_key text;
  bad boolean;
  failures int;
  passes int;
  incident uuid;
  age_seconds int;
  weekday int := extract(isodow from now() at time zone 'UTC');
  utc_hour int := extract(hour from now() at time zone 'UTC');
  weekend boolean := weekday = 6 or (weekday = 5 and utc_hour >= 22) or (weekday = 7 and utc_hour < 22);
  sym text;
begin
  select * into strict prior from public.infrastructure_health where id=1 for update;
  select * into sample from public.infrastructure_probe where id=1;
  snapshot := prior.checks;
  if sample.sampled_at is null or sample.sampled_at < now() - interval '3 minutes'
     or sample.sampled_at > now() + interval '30 seconds' then
    check_set := jsonb_build_object('monitor',jsonb_build_object('label','Oracle heartbeat',
      'state','critical','detail','No valid sample for 3 minutes. Check the VM, collector and database connection.'));
  elsif prior.sampled_at is null or sample.sampled_at > prior.sampled_at then
    check_set := sample.checks || jsonb_build_object('monitor',jsonb_build_object(
      'label','Oracle heartbeat','state','ok','detail','Sample received'));
    prior.sampled_at := sample.sampled_at;
  end if;

  -- Evaluate core quote freshness even when the VM has stopped reporting.
  foreach sym in array array['EURUSD','USDJPY','XAUUSD','BTC/USD','ETH/USD'] loop
    select floor(extract(epoch from now()-updated_at))::int into age_seconds
      from public.prices where symbol=sym;
    item := jsonb_build_object('label',sym,'state','ok','detail',coalesce(age_seconds::text || 's old','Missing quote'));
    if (sym not in ('BTC/USD','ETH/USD') and weekend) or (sym='XAUUSD' and utc_hour=22) then
      item := item || '{"state":"paused","detail":"Scheduled market break"}'::jsonb;
    elsif age_seconds is null or age_seconds >= 45 or age_seconds < -2 then
      item := item || '{"state":"critical"}'::jsonb;
    end if;
    check_set := check_set || jsonb_build_object(sym,item);
  end loop;

  for component_key,item in select * from jsonb_each(check_set) loop
    bad := item->>'state' in ('critical','warning');
    failures := case when bad then coalesce((snapshot->component_key->>'failures')::int,0)+1 else 0 end;
    passes := case when item->>'state'='ok' then coalesce((snapshot->component_key->>'passes')::int,0)+1 else 0 end;
    snapshot := snapshot || jsonb_build_object(component_key,item || jsonb_build_object(
      'failures',least(failures,2),'passes',least(passes,2),'at',now()));
    incident := null;
    if failures >= 2 or (component_key='monitor' and bad) then
      insert into public.infrastructure_incidents(component,label,detail,severity)
        values(component_key,item->>'label',item->>'detail',item->>'state')
        on conflict (component) where resolved_at is null do nothing returning id into incident;
      if incident is not null then
        insert into public.admin_notifications(type,severity,title,message,entity_type,entity_id)
          values('system_alert',item->>'state','Check '||(item->>'label'),
                 'Infrastructure monitor detected a problem. See Infrastructure Health for details.','infrastructure',incident::text);
      end if;
    elsif passes >= 2 and coalesce((prior.checks->component_key->>'passes')::int,0)<2 then
      update public.infrastructure_incidents set resolved_at=now()
        where component=component_key and resolved_at is null returning id into incident;
      if incident is not null then
        insert into public.admin_notifications(type,severity,title,message,entity_type,entity_id)
          values('system_alert','info','Recovered · '||(item->>'label'),
                 'Two consecutive checks passed.','infrastructure',incident::text);
      end if;
    end if;
  end loop;
  update public.infrastructure_health set checks=snapshot, sampled_at=prior.sampled_at, evaluated_at=now() where id=1;
end;
$$;
revoke all on function private.evaluate_infrastructure() from public, anon, authenticated, service_role;
select cron.schedule('tpp-infrastructure-health','* * * * *','select private.evaluate_infrastructure()');
