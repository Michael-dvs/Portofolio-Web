-- Migration: 202611270002_portfolio_v3_rls_and_grants.sql
-- Purpose: Enable strict RLS and least-privilege SELECT-only grants on all public.portfolio_* tables
-- Follows architecture.md §5.3 and Supabase security best practices (explicit TO anon, authenticated; no auth.role()).

begin;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'portfolio_release',
    'portfolio_profile',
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
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('revoke all on table public.%I from public, anon, authenticated;', tbl);
    execute format('grant select on table public.%I to anon, authenticated;', tbl);
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_release' and policyname = 'portfolio_release_public_select') then
    create policy "portfolio_release_public_select"
      on public.portfolio_release for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_profile' and policyname = 'portfolio_profile_public_select') then
    create policy "portfolio_profile_public_select"
      on public.portfolio_profile for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_experiences' and policyname = 'portfolio_experiences_public_select') then
    create policy "portfolio_experiences_public_select"
      on public.portfolio_experiences for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_projects' and policyname = 'portfolio_projects_public_select') then
    create policy "portfolio_projects_public_select"
      on public.portfolio_projects for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_innovations' and policyname = 'portfolio_innovations_public_select') then
    create policy "portfolio_innovations_public_select"
      on public.portfolio_innovations for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_credentials' and policyname = 'portfolio_credentials_public_select') then
    create policy "portfolio_credentials_public_select"
      on public.portfolio_credentials for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_expertise' and policyname = 'portfolio_expertise_public_select') then
    create policy "portfolio_expertise_public_select"
      on public.portfolio_expertise for select to anon, authenticated
      using (editorial_state = 'published');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_project_details' and policyname = 'portfolio_project_details_public_select') then
    create policy "portfolio_project_details_public_select"
      on public.portfolio_project_details for select to anon, authenticated
      using (
        editorial_state = 'published'
        and exists (
          select 1 from public.portfolio_projects p
          where p.id = project_id and p.editorial_state = 'published'
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_innovation_details' and policyname = 'portfolio_innovation_details_public_select') then
    create policy "portfolio_innovation_details_public_select"
      on public.portfolio_innovation_details for select to anon, authenticated
      using (
        editorial_state = 'published'
        and exists (
          select 1 from public.portfolio_innovations i
          where i.id = innovation_id and i.editorial_state = 'published'
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_assets' and policyname = 'portfolio_assets_public_select') then
    create policy "portfolio_assets_public_select"
      on public.portfolio_assets for select to anon, authenticated
      using (editorial_state = 'published' and approval_state = 'approved');
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'portfolio_asset_links' and policyname = 'portfolio_asset_links_public_select') then
    create policy "portfolio_asset_links_public_select"
      on public.portfolio_asset_links for select to anon, authenticated
      using (
        editorial_state = 'published'
        and exists (
          select 1 from public.portfolio_assets a
          where a.id = asset_id and a.editorial_state = 'published' and a.approval_state = 'approved'
        )
      );
  end if;
end $$;

commit;
