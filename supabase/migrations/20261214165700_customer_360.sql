-- Private admin work log. The server derives the staff role and actor from the verified session.
create table public.customer_case_notes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null,
  team text not null check (team in ('support','finance','super_admin')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  due_on date,
  completed_at timestamptz,
  completed_by uuid,
  check ((completed_at is null)=(completed_by is null)),
  check (due_on is not null or completed_at is null)
);
create index customer_log_order on public.customer_case_notes(customer_id,created_at desc);
create index customer_next_action on public.customer_case_notes(due_on,customer_id) where completed_at is null and due_on is not null;
alter table public.customer_case_notes enable row level security;
revoke all on public.customer_case_notes from public, anon, authenticated, service_role;
grant select,insert,update(completed_at,completed_by) on public.customer_case_notes to service_role;
create policy no_customer_note_clients on public.customer_case_notes as restrictive for all to anon,authenticated using(false) with check(false);

create function public.customer_360_directory(p_scope text,p_search text,p_queue text,p_page integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
with input as (
  select lower(left(btrim(coalesce(p_search,'')),128)) as q,
    p_scope in ('super_admin','support') as ops,
    p_scope in ('super_admin','finance') as money,
    (now() at time zone 'Asia/Kolkata')::date as today
), matches as materialized (
  select u.id,u.created_at,
    u.id in (select d.user_id from public.kyc_documents d where d.status='pending') as review,
    i.ops and u.id in (select s.user_id from public.support_tickets s where s.status in ('open','in_progress') and s.last_sender='user') as reply,
    i.money and u.id in (select p.user_id from public.payouts p where p.status='pending') as payout,
    u.id in (select n.customer_id from public.customer_case_notes n where n.completed_at is null and n.due_on<=i.today
      and (p_scope='super_admin' or n.team=p_scope)) as due,
    u.status in ('suspended','banned') as restricted,
    u.id in (select n.customer_id from public.customer_case_notes n where n.completed_at is null and n.due_on is not null
      and (p_scope='super_admin' or n.team=p_scope)) as scheduled
  from public.profiles u cross join input i
  where p_scope in ('super_admin','support','finance') and (
    i.q='' or position(i.q in lower(u.email))>0 or position(i.q in lower(u.display_name))>0
    or position(i.q in lower(concat_ws(' ',u.first_name,u.last_name)))>0
    or position(i.q in u.phone_number)>0 or u.id::text=i.q
    or (i.q ~ '^[+0-9 ()-]+$' and length(regexp_replace(i.q,'[^0-9]','','g'))>=4
        and position(regexp_replace(i.q,'[^0-9]','','g') in regexp_replace(u.phone_number,'[^0-9]','','g'))>0)
    or (i.ops and u.id in (select t.user_id from public.trading_accounts t cross join input j
      where position(j.q in lower(t.account_number))>0 or lower(t.login)=j.q or t.terminal_account_id::text=j.q or t.id::text=j.q))
    or (i.money and u.id in (select p.user_id from public.purchases p cross join input j
      where position(j.q in lower(p.order_id))>0 or position(j.q in lower(p.invoice_number))>0 or p.id::text=j.q))
  )
), selected as materialized (
  select * from matches where case p_queue when 'kyc' then review when 'reply' then reply when 'payout' then payout
    when 'due' then due when 'restricted' then restricted when 'scheduled' then scheduled else p_queue='all' end
), page as (
  select * from selected order by created_at desc,id desc limit 25 offset (least(greatest(p_page,1),100000)-1)*25
)
select jsonb_build_object('total',(select count(*) from selected),
  'counts',(select jsonb_build_object('all',count(*),'reply',count(*) filter(where reply),'kyc',count(*) filter(where review),
    'payout',count(*) filter(where payout),'due',count(*) filter(where due),'restricted',count(*) filter(where restricted),
    'scheduled',count(*) filter(where scheduled)) from matches),
  'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id desc) from (
    select m.*,u.email,u.phone_number,u.status,u.kyc_status,coalesce(nullif(btrim(u.display_name),''),nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),'')) as name,
      (select min(n.due_on) from public.customer_case_notes n where n.customer_id=m.id and n.completed_at is null
        and (p_scope='super_admin' or n.team=p_scope)) as next_due
    from page m join public.profiles u on u.id=m.id) r),'[]'::jsonb));
$$;
revoke all on function public.customer_360_directory(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.customer_360_directory(text,text,text,integer) to service_role;

-- Only retrieve records for this exact profile. Terminal records also require matching ownership.
create function public.customer_360_profile(p_scope text,p_customer uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
with viewer as (
 select p_scope in ('super_admin','support') as ops,p_scope in ('super_admin','finance') as money
), account_list as materialized (
 select t.id,t.account_number,t.program_key,t.phase_index,t.status as crm_status,t.phase,t.starting_balance,t.created_at,t.passed_at,t.breached_at,
   coalesce(t.breach_reason,a.breach_reason) as breach_reason,a.status as terminal_status,a.balance,a.equity,a.updated_at,a.id as terminal_id,
   (select count(*) from public.positions pos where pos.account_id=a.id) as positions,
   (select count(*) from public.orders ord where ord.account_id=a.id and ord.status='working') as working
 from public.trading_accounts t left join public.accounts a on a.id=t.terminal_account_id and a.user_id=t.user_id
 where t.user_id=p_customer and (select ops from viewer)
)
select jsonb_build_object(
  'profile',jsonb_build_object('id',u.id,'name',coalesce(nullif(btrim(u.display_name),''),nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),'')),
   'email',u.email,'phone',u.phone_number,'country',u.country,'status',u.status,'kyc',u.kyc_status,'joined',u.created_at),
  'accounts',case when v.ops then coalesce((select jsonb_agg(t order by t.created_at desc) from account_list t),'[]'::jsonb) end,
  'tickets',case when v.ops then coalesce((select jsonb_agg(s order by s.updated_at desc) from (
    select id,subject,status,priority,last_sender,created_at,coalesce(last_message_at,updated_at,created_at) as updated_at
    from public.support_tickets where user_id=p_customer) s),'[]'::jsonb) end,
  'kyc',coalesce((select jsonb_agg(d order by d.created_at desc) from (
    select id,document_type,status,created_at,reviewed_at from public.kyc_documents where user_id=p_customer) d),'[]'::jsonb),
  'orders',case when v.money then coalesce((select jsonb_agg(p order by p.created_at desc) from (
    select id,order_id,invoice_number,kind,program_key,account_size,price_amount,payment_status,promo_code,created_at,paid_at,refund_status,refund_amount
    from public.purchases where user_id=p_customer and payment_status is distinct from 'test') p),'[]'::jsonb) end,
  'payouts',case when v.money then coalesce((select jsonb_agg(p order by p.created_at desc) from (
    select id,amount,status,created_at,processed_at from public.payouts where user_id=p_customer) p),'[]'::jsonb) end,
  'paid',case when v.money then (select coalesce(sum(price_amount),0) from public.purchases where user_id=p_customer and payment_status='paid') end,
  'paid_out',case when v.money then (select coalesce(sum(amount),0) from public.payouts where user_id=p_customer and status='paid') end,
  'affiliate',case when v.money then (select jsonb_build_object('code',referral_code,'referrals',total_referrals,'earnings',total_earnings,
      'pending',pending_payout,'status',status) from public.affiliates where user_id=p_customer) end,
  'certificates',case when v.money then coalesce((select jsonb_agg(c order by c.issued_at desc) from (
    select number,kind,status,issued_at from public.certificates where user_id=p_customer and is_test is not true) c),'[]'::jsonb) end,
  'notes',coalesce((select jsonb_agg(n order by n.created_at desc) from (
    select x.id,x.body,x.team,x.created_at,x.due_on,x.completed_at,
      coalesce(nullif(a.display_name,''),a.email,'Admin') as author,coalesce(nullif(b.display_name,''),b.email) as closer
    from public.customer_case_notes x left join public.profiles a on a.id=x.author_id left join public.profiles b on b.id=x.completed_by
    where x.customer_id=p_customer and (p_scope='super_admin' or x.team=p_scope)) n),'[]'::jsonb),
  'today',(now() at time zone 'Asia/Kolkata')::date)
from public.profiles u cross join viewer v where u.id=p_customer and (v.ops or v.money);
$$;
revoke all on function public.customer_360_profile(text,uuid) from public,anon,authenticated;
grant execute on function public.customer_360_profile(text,uuid) to service_role;
notify pgrst,'reload schema';
