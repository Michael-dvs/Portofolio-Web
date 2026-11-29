-- Migration: 202611290003_cms_rls_grants_and_storage.sql
-- Target: fjzwxziydzloptrdhfwa (owner-approved)
-- Purpose:
--   1. Enforce strict least-privilege RLS and SQL grants across all CMS and content tables.
--   2. Prevent non-admin authenticated users and anon from accessing drafts, revisions, audit logs,
--      or performing writes.
--   3. Protect portfolio_profile and portfolio_release from deletion and portfolio_admins from client writes.
--   4. Create portfolio-private and portfolio-public Storage buckets with strict admin write policies.

begin;

-- 1. Enable RLS and revoke default privileges on all new tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'portfolio_admins',
    'portfolio_drafts',
    'portfolio_revisions',
    'portfolio_audit_log',
    'portfolio_publish_runs',
    'portfolio_slug_redirects'
  ] loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('revoke all on table public.%I from public, anon, authenticated;', tbl);
  end loop;
end $$;

-- 2. portfolio_admins: authenticated can SELECT ONLY their own active admin row; zero client writes
grant select on table public.portfolio_admins to authenticated;

drop policy if exists "portfolio_admins_self_select" on public.portfolio_admins;
create policy "portfolio_admins_self_select"
  on public.portfolio_admins
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and is_active = true
    and revoked_at is null
  );

-- 3. Private admin-only operational tables: ZERO anon grants, admin-only authenticated policies
grant select, insert, update, delete on table public.portfolio_drafts to authenticated;
grant select, insert on table public.portfolio_revisions to authenticated;
grant select, insert on table public.portfolio_audit_log to authenticated;
grant select, insert, update on table public.portfolio_publish_runs to authenticated;

drop policy if exists "portfolio_drafts_admin_select" on public.portfolio_drafts;
create policy "portfolio_drafts_admin_select"
  on public.portfolio_drafts for select to authenticated
  using (public.portfolio_is_admin());

drop policy if exists "portfolio_drafts_admin_insert" on public.portfolio_drafts;
create policy "portfolio_drafts_admin_insert"
  on public.portfolio_drafts for insert to authenticated
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_drafts_admin_update" on public.portfolio_drafts;
create policy "portfolio_drafts_admin_update"
  on public.portfolio_drafts for update to authenticated
  using (public.portfolio_is_admin())
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_drafts_admin_delete" on public.portfolio_drafts;
create policy "portfolio_drafts_admin_delete"
  on public.portfolio_drafts for delete to authenticated
  using (public.portfolio_is_admin());

drop policy if exists "portfolio_revisions_admin_select" on public.portfolio_revisions;
create policy "portfolio_revisions_admin_select"
  on public.portfolio_revisions for select to authenticated
  using (public.portfolio_is_admin());

drop policy if exists "portfolio_revisions_admin_insert" on public.portfolio_revisions;
create policy "portfolio_revisions_admin_insert"
  on public.portfolio_revisions for insert to authenticated
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_audit_log_admin_select" on public.portfolio_audit_log;
create policy "portfolio_audit_log_admin_select"
  on public.portfolio_audit_log for select to authenticated
  using (public.portfolio_is_admin());

drop policy if exists "portfolio_audit_log_admin_insert" on public.portfolio_audit_log;
create policy "portfolio_audit_log_admin_insert"
  on public.portfolio_audit_log for insert to authenticated
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_publish_runs_admin_select" on public.portfolio_publish_runs;
create policy "portfolio_publish_runs_admin_select"
  on public.portfolio_publish_runs for select to authenticated
  using (public.portfolio_is_admin());

drop policy if exists "portfolio_publish_runs_admin_insert" on public.portfolio_publish_runs;
create policy "portfolio_publish_runs_admin_insert"
  on public.portfolio_publish_runs for insert to authenticated
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_publish_runs_admin_update" on public.portfolio_publish_runs;
create policy "portfolio_publish_runs_admin_update"
  on public.portfolio_publish_runs for update to authenticated
  using (public.portfolio_is_admin())
  with check (public.portfolio_is_admin());

-- 4. Slug redirects: public SELECT for build/routing, admin-only mutations
grant select on table public.portfolio_slug_redirects to anon, authenticated;
grant insert, update, delete on table public.portfolio_slug_redirects to authenticated;

drop policy if exists "portfolio_slug_redirects_public_select" on public.portfolio_slug_redirects;
create policy "portfolio_slug_redirects_public_select"
  on public.portfolio_slug_redirects for select to anon, authenticated
  using (true);

drop policy if exists "portfolio_slug_redirects_admin_insert" on public.portfolio_slug_redirects;
create policy "portfolio_slug_redirects_admin_insert"
  on public.portfolio_slug_redirects for insert to authenticated
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_slug_redirects_admin_update" on public.portfolio_slug_redirects;
create policy "portfolio_slug_redirects_admin_update"
  on public.portfolio_slug_redirects for update to authenticated
  using (public.portfolio_is_admin())
  with check (public.portfolio_is_admin());

drop policy if exists "portfolio_slug_redirects_admin_delete" on public.portfolio_slug_redirects;
create policy "portfolio_slug_redirects_admin_delete"
  on public.portfolio_slug_redirects for delete to authenticated
  using (public.portfolio_is_admin());

-- 5. Existing 11 public.portfolio_* content tables:
--    Keep anon strictly SELECT-only on published rows (existing policies intact).
--    Grant authenticated admin-gated CRUD; protect singleton profile & release from DELETE.
grant insert, update on table public.portfolio_release to authenticated;
grant insert, update on table public.portfolio_profile to authenticated;

do $$
declare
  tbl text;
begin
  -- Singleton tables (no DELETE granted)
  foreach tbl in array array[
    'portfolio_release',
    'portfolio_profile'
  ] loop
    execute format('drop policy if exists "%s_admin_select" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_select" on public.%I for select to authenticated using (public.portfolio_is_admin());', tbl, tbl);

    execute format('drop policy if exists "%s_admin_insert" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_insert" on public.%I for insert to authenticated with check (public.portfolio_is_admin());', tbl, tbl);

    execute format('drop policy if exists "%s_admin_update" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_update" on public.%I for update to authenticated using (public.portfolio_is_admin()) with check (public.portfolio_is_admin());', tbl, tbl);
  end loop;

  -- Collection tables (full admin CRUD)
  foreach tbl in array array[
    'portfolio_experiences',
    'portfolio_projects',
    'portfolio_project_details',
    'portfolio_innovations',
    'portfolio_innovation_details',
    'portfolio_credentials',
    'portfolio_expertise',
    'portfolio_assets',
    'portfolio_asset_links'
  ] loop
    execute format('grant insert, update, delete on table public.%I to authenticated;', tbl);

    execute format('drop policy if exists "%s_admin_select" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_select" on public.%I for select to authenticated using (public.portfolio_is_admin());', tbl, tbl);

    execute format('drop policy if exists "%s_admin_insert" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_insert" on public.%I for insert to authenticated with check (public.portfolio_is_admin());', tbl, tbl);

    execute format('drop policy if exists "%s_admin_update" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_update" on public.%I for update to authenticated using (public.portfolio_is_admin()) with check (public.portfolio_is_admin());', tbl, tbl);

    execute format('drop policy if exists "%s_admin_delete" on public.%I;', tbl, tbl);
    execute format('create policy "%s_admin_delete" on public.%I for delete to authenticated using (public.portfolio_is_admin());', tbl, tbl);
  end loop;
end $$;

-- 6. Dedicated Storage buckets: portfolio-private (private) and portfolio-public (public)
--    Existing legacy buckets (`images`, `cv`) remain untouched.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'portfolio-private',
  'portfolio-private',
  false,
  15728640,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'portfolio-public',
  'portfolio-public',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'application/pdf']
)
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS policies for portfolio-private (admin-only read/write/update/delete; zero public access)
drop policy if exists "portfolio_private_admin_select" on storage.objects;
create policy "portfolio_private_admin_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'portfolio-private' and public.portfolio_is_admin());

drop policy if exists "portfolio_private_admin_insert" on storage.objects;
create policy "portfolio_private_admin_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'portfolio-private' and public.portfolio_is_admin());

drop policy if exists "portfolio_private_admin_update" on storage.objects;
create policy "portfolio_private_admin_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'portfolio-private' and public.portfolio_is_admin())
  with check (bucket_id = 'portfolio-private' and public.portfolio_is_admin());

drop policy if exists "portfolio_private_admin_delete" on storage.objects;
create policy "portfolio_private_admin_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'portfolio-private' and public.portfolio_is_admin());

-- Storage RLS policies for portfolio-public (admin-only write/update/delete; direct public object delivery via bucket public flag)
drop policy if exists "portfolio_public_admin_select" on storage.objects;
create policy "portfolio_public_admin_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'portfolio-public' and public.portfolio_is_admin());

drop policy if exists "portfolio_public_admin_insert" on storage.objects;
create policy "portfolio_public_admin_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'portfolio-public' and public.portfolio_is_admin());

drop policy if exists "portfolio_public_admin_update" on storage.objects;
create policy "portfolio_public_admin_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'portfolio-public' and public.portfolio_is_admin())
  with check (bucket_id = 'portfolio-public' and public.portfolio_is_admin());

drop policy if exists "portfolio_public_admin_delete" on storage.objects;
create policy "portfolio_public_admin_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'portfolio-public' and public.portfolio_is_admin());

commit;
