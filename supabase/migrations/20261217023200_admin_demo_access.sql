-- Read-only demo access to the admin panel, for showing the panel to a prospective buyer.
--
-- Kept apart from admin_roles on purpose. private.is_admin() and the RLS policies count any admin_roles
-- row (or profiles.is_admin) as a full admin with write access straight through the Supabase API, so a
-- demo viewer must never get one. With no row there, everything that already checks admin access keeps
-- refusing the viewer; only the website code that reads this table lets it look, and only at GET requests
-- and page renders (src/lib/admin-auth.ts).
--
-- One row per account. Access ends at expires_at (at most 7 days after it was granted) or when
-- revoked_at is set (the Revoke button on /admin/roles). Granting again reuses the row.
-- Only the service role reads or writes it: RLS on, no policies, no grants to anon or authenticated.

create table if not exists public.admin_demo_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  granted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  constraint admin_demo_access_window check (expires_at > granted_at and expires_at <= granted_at + interval '7 days')
);

alter table public.admin_demo_access enable row level security;
revoke all on table public.admin_demo_access from public, anon, authenticated;

comment on table public.admin_demo_access is
  'Read-only admin panel access for demos. Never add these users to admin_roles. Managed from /admin/roles.';
