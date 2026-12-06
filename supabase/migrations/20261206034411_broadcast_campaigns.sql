alter table public.broadcasts
  add column audience text not null default 'all'
    check (audience in ('all', 'no_paid_purchase', 'active_challenge', 'funded', 'affiliates')),
  add column starts_at timestamptz,
  add column visible_at timestamptz generated always as (greatest(published_at, starts_at)) stored,
  add column show_banner boolean not null default false,
  add column coupon_id uuid,
  add column offer_program_key text,
  add column offer_account_size integer check (offer_account_size > 0),
  drop constraint broadcasts_check2,
  add constraint broadcasts_cta_check check (
    (coupon_id is null and offer_program_key is null and offer_account_size is null
      and (cta_label is null) = (cta_url is null))
    or (coupon_id is not null and offer_program_key is not null and offer_account_size is not null
      and cta_label is not null and cta_url is null)
  ),
  add constraint broadcasts_schedule_check check (starts_at is null or expires_at is null or starts_at < expires_at);

-- Store the selected coupon ID as offer metadata. Coupon administration keeps its own lifecycle.
grant select (coupon_id, offer_program_key, offer_account_size, visible_at)
  on public.broadcasts to authenticated;

create index broadcasts_visible_order_idx on public.broadcasts (pinned desc, visible_at desc, id desc)
  where status = 'published';

create table public.broadcast_engagement (
  user_id uuid not null references auth.users(id) on delete cascade,
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade,
  dismissed_at timestamptz not null default statement_timestamp(),
  primary key (user_id, broadcast_id)
);
create index broadcast_engagement_broadcast_idx on public.broadcast_engagement (broadcast_id);

-- Keep each click timestamp so a repeat click after an order cannot erase the earlier attribution.
create table public.broadcast_clicks (
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  clicked_at timestamptz not null default statement_timestamp(),
  primary key (broadcast_id, user_id, clicked_at)
);
create index broadcast_clicks_user_idx on public.broadcast_clicks (user_id);

create table public.broadcast_purchase_attributions (
  purchase_id uuid primary key references public.purchases(id) on delete cascade,
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade
);
create index broadcast_purchase_attributions_campaign_idx on public.broadcast_purchase_attributions (broadcast_id);

alter table public.broadcast_engagement enable row level security;
alter table public.broadcast_clicks enable row level security;
alter table public.broadcast_purchase_attributions enable row level security;
revoke all on public.broadcast_engagement, public.broadcast_clicks, public.broadcast_purchase_attributions from public, anon, authenticated;
grant all on public.broadcast_engagement, public.broadcast_clicks, public.broadcast_purchase_attributions to service_role;
grant select (user_id, broadcast_id, dismissed_at) on public.broadcast_engagement to authenticated;
create policy broadcast_engagement_read_own on public.broadcast_engagement for select to authenticated
  using (user_id = (select auth.uid()));

-- Shared criteria for current audience membership. The caller must authorize the subject.
create function private.broadcast_audience_matches(p_user_id uuid, p_audience text) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select case p_audience
    when 'all' then true
    when 'no_paid_purchase' then not exists (
      select 1 from public.purchases p
      where p.user_id = p_user_id and p.price_amount > 0 and p.payment_status in ('paid', 'completed', 'refunded')
    )
    when 'active_challenge' then exists (
      select 1 from public.trading_accounts a
      where a.user_id = p_user_id and a.status in ('active', 'evaluation') and a.phase is distinct from 'funded'
    )
    when 'funded' then exists (
      select 1 from public.trading_accounts a
      where a.user_id = p_user_id and a.status in ('active', 'funded') and a.phase = 'funded'
    )
    when 'affiliates' then exists (
      select 1 from public.affiliates a where a.user_id = p_user_id and a.status in ('approved', 'active')
        and a.total_referrals > 0
    ) or exists (
      select 1 from public.staff_members s where s.user_id = p_user_id and s.active
    ) or exists (
      select 1 from public.partner_links l join public.staff_members s on s.user_id = l.partner_id and s.active
      where l.promoter_id = p_user_id and l.active
    )
    else false
  end;
$$;
revoke all on function private.broadcast_audience_matches(uuid, text) from public, anon, authenticated;
grant execute on function private.broadcast_audience_matches(uuid, text) to service_role;

-- One scoped audience lookup per query. The role never receives another user's financial/account data.
create function private.viewer_broadcast_audiences() returns text[]
language sql stable security definer set search_path = ''
as $$
  select array(
    select a.value from unnest(array['no_paid_purchase', 'active_challenge', 'funded', 'affiliates']) as a(value)
    where (select auth.uid()) is not null
      and not coalesce((select auth.jwt() ->> 'is_anonymous') = 'true', false)
      and private.broadcast_audience_matches((select auth.uid()), a.value)
  );
$$;
revoke all on function private.viewer_broadcast_audiences() from public, anon, authenticated;
grant execute on function private.viewer_broadcast_audiences() to authenticated;

alter policy broadcasts_read_active on public.broadcasts
  using (
    status = 'published'
    and (select auth.uid()) is not null
    and (starts_at is null or starts_at <= statement_timestamp())
    and (expires_at is null or expires_at > statement_timestamp())
    and not coalesce((select auth.jwt() ->> 'is_anonymous') = 'true', false)
    and (audience = 'all' or audience = any (coalesce((select private.viewer_broadcast_audiences()), '{}'::text[])))
  );

create function private.record_broadcast_engagement(p_broadcast_id uuid, p_event text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or coalesce((auth.jwt() ->> 'is_anonymous') = 'true', false)
    or p_event is null or p_event not in ('click', 'dismiss') then
    return false;
  end if;

  if not exists (
    select 1 from public.broadcasts b
    where b.id = p_broadcast_id and b.status = 'published'
      and (b.starts_at is null or b.starts_at <= statement_timestamp())
      and (b.expires_at is null or b.expires_at > statement_timestamp())
      and private.broadcast_audience_matches(viewer, b.audience)
      and case when p_event = 'click' then b.cta_label is not null else b.show_banner end
  ) then
    return false;
  end if;

  if p_event = 'click' then
    insert into public.broadcast_clicks (broadcast_id, user_id)
    values (p_broadcast_id, viewer)
    on conflict do nothing;
  else
    insert into public.broadcast_engagement (user_id, broadcast_id)
    values (viewer, p_broadcast_id)
    on conflict do nothing;
  end if;
  return true;
end;
$$;
revoke all on function private.record_broadcast_engagement(uuid, text) from public, anon, authenticated;
grant execute on function private.record_broadcast_engagement(uuid, text) to authenticated;

create function public.record_broadcast_click(p_broadcast_id uuid) returns boolean
language sql security invoker set search_path = ''
as $$ select private.record_broadcast_engagement(p_broadcast_id, 'click'); $$;

create function public.dismiss_broadcast_banner(p_broadcast_id uuid) returns void
language sql security invoker set search_path = ''
as $$ select private.record_broadcast_engagement(p_broadcast_id, 'dismiss'); $$;

revoke all on function public.record_broadcast_click(uuid), public.dismiss_broadcast_banner(uuid) from public, anon, authenticated;
grant execute on function public.record_broadcast_click(uuid), public.dismiss_broadcast_banner(uuid) to authenticated;

create or replace function public.announcement_bell() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'unread', (
      select count(*) from public.broadcasts b
      where not exists (
        select 1 from public.broadcast_reads r
        where r.broadcast_id = b.id and r.user_id = (select auth.uid())
      )
    ),
    'items', coalesce((
      select jsonb_agg(item order by item.pinned desc, item.published_at desc, item.id desc)
      from (
        select b.id, b.title, b.summary, b.visible_at as published_at, b.pinned,
          exists (
            select 1 from public.broadcast_reads r
            where r.broadcast_id = b.id and r.user_id = (select auth.uid())
          ) as is_read
        from public.broadcasts b
        order by b.pinned desc, b.visible_at desc, b.id desc
        limit 3
      ) item
    ), '[]'::jsonb),
    'banner', (
      select to_jsonb(banner) from (
        select b.id, b.title, b.summary, b.expires_at
        from public.broadcasts b
        where b.show_banner and not exists (
          select 1 from public.broadcast_engagement e
          where e.user_id = (select auth.uid()) and e.broadcast_id = b.id
        )
        order by b.pinned desc, b.visible_at desc, b.id desc
        limit 1
      ) banner
    )
  );
$$;
grant select (expires_at, show_banner) on public.broadcasts to authenticated;

create function public.broadcast_audience_count(p_audience text) returns bigint
language sql stable security invoker set search_path = ''
as $$
  select count(*) from public.profiles p
  where p.signup_details_pending is distinct from true
    and private.broadcast_audience_matches(p.id, p_audience);
$$;

create function public.broadcast_campaign_stats(p_broadcast_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'eligible', public.broadcast_audience_count(b.audience),
    'opens', (select count(*) from public.broadcast_reads r where r.broadcast_id = b.id),
    'clicks', (select count(distinct c.user_id) from public.broadcast_clicks c where c.broadcast_id = b.id),
    'purchases', (
      select count(*) from public.broadcast_purchase_attributions a
      join public.purchases p on p.id = a.purchase_id
      where a.broadcast_id = b.id and p.payment_status in ('paid', 'completed') and p.price_amount > 0
    )
  )
  from public.broadcasts b where b.id = p_broadcast_id;
$$;

create function public.record_broadcast_purchase_attribution(p_broadcast_id uuid, p_user_id uuid, p_purchase_id uuid) returns void
language sql security invoker set search_path = ''
as $$
  insert into public.broadcast_purchase_attributions (purchase_id, broadcast_id)
  select p.id, b.id
  from public.purchases p
  join public.broadcasts b on b.id = p_broadcast_id
  left join public.tpp_coupons c on c.id = b.coupon_id
  where p.id = p_purchase_id and p.user_id = p_user_id
    and p.kind = 'challenge' and p.price_amount > 0
    and exists (
      select 1 from public.broadcast_clicks e where e.user_id = p.user_id and e.broadcast_id = b.id
        and e.clicked_at between p.created_at - interval '24 hours' and p.created_at
    )
    and b.status = 'published' and b.visible_at <= p.created_at
    and (b.expires_at is null or b.expires_at > p.created_at)
    and (b.coupon_id is null or (
      p.program_key = b.offer_program_key and p.account_size = b.offer_account_size and p.promo_code = c.code
    ))
  on conflict (purchase_id) do nothing;
$$;

revoke all on function public.broadcast_audience_count(text), public.broadcast_campaign_stats(uuid),
  public.record_broadcast_purchase_attribution(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.broadcast_audience_count(text), public.broadcast_campaign_stats(uuid),
  public.record_broadcast_purchase_attribution(uuid, uuid, uuid) to service_role;
