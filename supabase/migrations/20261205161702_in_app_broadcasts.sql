create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(body) <= 3000),
  summary text generated always as (left(body, 180)) stored,
  image_path text unique,
  image_alt text check (char_length(btrim(image_alt)) between 1 and 160),
  cta_label text check (char_length(btrim(cta_label)) between 1 and 32),
  cta_url text check (char_length(cta_url) between 1 and 2048),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  pinned boolean not null default false,
  expires_at timestamptz,
  published_at timestamptz,
  revision integer not null default 1 check (revision > 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((status = 'draft') = (published_at is null)),
  check (status = 'draft' or char_length(btrim(body)) > 0),
  check ((cta_label is null) = (cta_url is null)),
  check ((image_path is null) = (image_alt is null))
);

create index broadcasts_active_order_idx on public.broadcasts (pinned desc, published_at desc, id desc)
  where status = 'published';
create index broadcasts_updated_order_idx on public.broadcasts (updated_at desc, id desc);
create index broadcasts_author_idx on public.broadcasts (created_by) where created_by is not null;

create table public.broadcast_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  broadcast_id uuid not null references public.broadcasts(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, broadcast_id)
);

create index broadcast_reads_broadcast_idx on public.broadcast_reads (broadcast_id);

alter table public.broadcasts enable row level security;
alter table public.broadcast_reads enable row level security;

revoke all on public.broadcasts, public.broadcast_reads from public, anon, authenticated;
grant all on public.broadcasts, public.broadcast_reads to service_role;
grant select (id, title, body, summary, image_path, image_alt, cta_label, cta_url, pinned, published_at, expires_at)
  on public.broadcasts to authenticated;
grant select on public.broadcast_reads to authenticated;
grant insert (user_id, broadcast_id) on public.broadcast_reads to authenticated;

create policy broadcasts_read_active on public.broadcasts for select to authenticated
  using (
    status = 'published'
    and (expires_at is null or expires_at > statement_timestamp())
    and not coalesce((select auth.jwt() ->> 'is_anonymous') = 'true', false)
  );

create policy broadcast_reads_select_own on public.broadcast_reads for select to authenticated
  using (user_id = (select auth.uid()));

create policy broadcast_reads_insert_own on public.broadcast_reads for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.broadcasts b where b.id = broadcast_id)
  );

-- The bell reads one small result directly from PostgREST. Opening a message records a receipt.
create function public.announcement_bell() returns jsonb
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
        select b.id, b.title, b.summary, b.published_at, b.pinned,
          exists (
            select 1 from public.broadcast_reads r
            where r.broadcast_id = b.id and r.user_id = (select auth.uid())
          ) as is_read
        from public.broadcasts b
        order by b.pinned desc, b.published_at desc, b.id desc
        limit 3
      ) item
    ), '[]'::jsonb)
  );
$$;

create function public.mark_announcement_read(p_broadcast_id uuid) returns void
language sql security invoker set search_path = ''
as $$
  insert into public.broadcast_reads (user_id, broadcast_id)
  select (select auth.uid()), b.id from public.broadcasts b
  where b.id = p_broadcast_id and (select auth.uid()) is not null
  on conflict do nothing;
$$;

revoke all on function public.announcement_bell(), public.mark_announcement_read(uuid) from public, anon, authenticated;
grant execute on function public.announcement_bell(), public.mark_announcement_read(uuid) to authenticated;

-- The server checks Super Admin access or published visibility before signing an image URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('broadcast-images', 'broadcast-images', false, 3145728, array['image/jpeg', 'image/png', 'image/webp']);
