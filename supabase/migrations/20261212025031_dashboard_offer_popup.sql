set local lock_timeout = '3s';

alter table public.broadcasts
  add column show_popup boolean not null default false;

grant select (show_popup) on public.broadcasts to authenticated;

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
        select b.id, b.title, b.summary, b.expires_at, b.show_popup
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
