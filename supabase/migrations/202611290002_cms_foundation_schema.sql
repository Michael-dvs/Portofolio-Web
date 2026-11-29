-- Migration: 202611290002_cms_foundation_schema.sql
-- Target: fjzwxziydzloptrdhfwa (owner-approved)
-- Purpose:
--   1. Remediate mutable search_path warnings on 3 legacy v2 functions.
--   2. Add UUID-based single-owner administrator registry (portfolio_admins) and SECURITY INVOKER helper.
--   3. Add additive CMS columns to existing public.portfolio_* content tables (preserving all rows).
--   4. Create private admin-only tables (portfolio_drafts, portfolio_revisions, portfolio_audit_log,
--      portfolio_publish_runs) and public-safe portfolio_slug_redirects.

begin;

-- 1. Remediate 3 legacy v2 functions with fixed search_path (owner-approved)
alter function public.update_updated_at_column() set search_path = '';
alter function public.set_updated_at() set search_path = '';
alter function public.reorder_site_sections(text[]) set search_path = '';

-- 2. Administrator registry (explicit UUID authorization; never self-assignable)
create table if not exists public.portfolio_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'owner' check (role in ('owner')),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz
);

-- SECURITY INVOKER helper: relies on portfolio_admins SELECT policy scoped to auth.uid()
create or replace function public.portfolio_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.portfolio_admins a
    where a.user_id = (select auth.uid())
      and a.is_active = true
      and a.revoked_at is null
  );
$$;

revoke all on function public.portfolio_is_admin() from public;
grant execute on function public.portfolio_is_admin() to authenticated;

-- 3. Additive CMS columns on existing portfolio_* tables (backward-compatible)
alter table public.portfolio_profile
  add column if not exists section_visibility jsonb not null default '{"about":true,"experience":true,"selectedWork":true,"expertise":true,"awards":true,"education":true,"credentials":true,"contact":true}'::jsonb,
  add column if not exists version integer not null default 1;

alter table public.portfolio_profile
  drop constraint if exists portfolio_profile_section_visibility_check;
alter table public.portfolio_profile
  add constraint portfolio_profile_section_visibility_check
  check (jsonb_typeof(section_visibility) = 'object');

alter table public.portfolio_profile
  drop constraint if exists portfolio_profile_version_check;
alter table public.portfolio_profile
  add constraint portfolio_profile_version_check
  check (version >= 1);

alter table public.portfolio_experiences
  add column if not exists is_current boolean not null default false,
  add column if not exists institution_logo_key text,
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_projects
  add column if not exists demo_url text check (demo_url is null or demo_url ~ '^https://'),
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_project_details
  add column if not exists extra_blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(extra_blocks) = 'array'),
  add column if not exists verified_results text,
  add column if not exists version integer not null default 1 check (version >= 1);

alter table public.portfolio_innovations
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_innovation_details
  add column if not exists extra_blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(extra_blocks) = 'array'),
  add column if not exists version integer not null default 1 check (version >= 1);

alter table public.portfolio_credentials
  add column if not exists approved_credential_id text,
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_expertise
  add column if not exists skill_icons jsonb not null default '{}'::jsonb check (jsonb_typeof(skill_icons) = 'object'),
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_assets
  add column if not exists category text not null default 'projects',
  add column if not exists file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  add column if not exists original_filename text,
  add column if not exists storage_visibility text not null default 'public',
  add column if not exists public_bucket text,
  add column if not exists public_object_path text,
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists archived_at timestamptz;

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_category_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_category_check
  check (category in ('profile', 'experience', 'projects', 'research', 'certificates', 'documents', 'logos'));

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_storage_visibility_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_storage_visibility_check
  check (storage_visibility in ('private', 'public'));

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_kind_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_kind_check
  check (kind in (
    'portrait',
    'project_image',
    'cv_pdf',
    'certificate',
    'certificate_pdf',
    'experience_photo',
    'innovation_photo',
    'institution_logo',
    'og_image'
  ));

alter table public.portfolio_asset_links
  drop constraint if exists portfolio_asset_links_purpose_check;
alter table public.portfolio_asset_links
  add constraint portfolio_asset_links_purpose_check
  check (purpose in (
    'hero_portrait',
    'public_cv',
    'hero_media',
    'gallery',
    'experience_photo',
    'award_photo',
    'certificate_preview',
    'certificate_pdf',
    'institution_logo'
  ));

-- Backfill sensible defaults on existing rows
update public.portfolio_experiences
set is_current = true
where period_label ilike '%Present%' and is_current = false;

update public.portfolio_assets
set category = case kind
  when 'portrait' then 'profile'
  when 'experience_photo' then 'experience'
  when 'project_image' then 'projects'
  when 'innovation_photo' then 'research'
  when 'certificate' then 'certificates'
  when 'certificate_pdf' then 'certificates'
  when 'cv_pdf' then 'documents'
  when 'institution_logo' then 'logos'
  else 'projects'
end,
public_bucket = coalesce(public_bucket, bucket),
public_object_path = coalesce(public_object_path, object_path)
where public_bucket is null or public_object_path is null;

-- 4. Separate admin-only working drafts table (prevents anon RLS column leakage on published rows)
create table if not exists public.portfolio_drafts (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in (
    'profile',
    'experience',
    'project',
    'project_detail',
    'innovation',
    'innovation_detail',
    'credential',
    'expertise',
    'asset'
  )),
  entity_id uuid not null,
  source_key text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  base_version integer not null default 1 check (base_version >= 1),
  status text not null default 'draft' check (status in ('draft', 'ready_to_publish')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (entity_type, entity_id)
);

create index if not exists idx_portfolio_drafts_status_updated on public.portfolio_drafts (status, updated_at desc);

-- 5. Recoverable revision history
create table if not exists public.portfolio_revisions (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in (
    'profile',
    'experience',
    'project',
    'project_detail',
    'innovation',
    'innovation_detail',
    'credential',
    'expertise',
    'asset',
    'release'
  )),
  entity_id uuid not null,
  source_key text not null,
  revision_number integer not null check (revision_number >= 1),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  change_summary text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_portfolio_revisions_entity_created
  on public.portfolio_revisions (entity_type, entity_id, created_at desc);

-- 6. Lightweight administrative audit log
create table if not exists public.portfolio_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  actor_email text,
  entity_type text not null,
  entity_id uuid,
  source_key text,
  operation text not null,
  revision_id uuid references public.portfolio_revisions(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_portfolio_audit_log_created
  on public.portfolio_audit_log (created_at desc);

-- 7. Publication & deploy hook run history
create table if not exists public.portfolio_publish_runs (
  id uuid primary key default gen_random_uuid(),
  release_revision integer not null check (release_revision >= 1),
  status text not null default 'pending' check (status in ('pending', 'publishing', 'published', 'failed')),
  target_mode text not null default 'deploy_hook' check (target_mode in ('deploy_hook', 'local_snapshot')),
  trigger_summary text,
  deploy_job_id text,
  error_message text,
  published_items_count integer not null default 0 check (published_items_count >= 0),
  triggered_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_portfolio_publish_runs_created
  on public.portfolio_publish_runs (created_at desc);

-- 8. Published slug redirects (prevents broken inbound links on published slug edits)
create table if not exists public.portfolio_slug_redirects (
  old_path text primary key check (old_path ~ '^/[a-z0-9/_-]+$'),
  new_path text not null check (new_path ~ '^/[a-z0-9/_-]+$'),
  entity_type text not null check (entity_type in ('project', 'innovation')),
  status_code integer not null default 301 check (status_code in (301, 308, 410)),
  created_at timestamptz not null default timezone('utc', now())
);

-- Updated-at triggers for new mutable tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'portfolio_admins',
    'portfolio_drafts',
    'portfolio_publish_runs'
  ] loop
    if not exists (
      select 1
      from pg_trigger
      where tgname = format('trg_%s_updated_at', tbl)
        and tgrelid = format('public.%I', tbl)::regclass
    ) then
      execute format(
        'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.portfolio_set_updated_at();',
        tbl,
        tbl
      );
    end if;
  end loop;
end $$;

commit;
