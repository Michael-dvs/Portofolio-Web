-- Migration: 202611270001_portfolio_v3_schema.sql
-- Purpose: Create non-colliding public.portfolio_* tables for Michael-dvs Portfolio v3
-- Target: fjzwxziydzloptrdhfwa (leaves all legacy v2 tables untouched)
-- Security: No private phone, availability, KPPS, raw certificate IDs, or internal notes in public tables.

begin;

-- Deterministic trigger function with fixed search_path and SECURITY INVOKER
create or replace function public.portfolio_set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 1. Release snapshot marker for atomic build verification
create table if not exists public.portfolio_release (
  id uuid primary key default gen_random_uuid(),
  release_key text not null unique check (release_key = 'current'),
  revision_number integer not null default 1 check (revision_number >= 1),
  content_baseline text not null,
  published_at timestamptz not null default timezone('utc', now()),
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 2. Singleton public profile
create table if not exists public.portfolio_profile (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (source_key = 'primary'),
  full_name text not null,
  wordmark text not null,
  headline text not null,
  hero_eyebrow text not null,
  hero_bio text not null,
  about_heading text not null,
  about_paragraphs jsonb not null default '[]'::jsonb check (jsonb_typeof(about_paragraphs) = 'array'),
  education jsonb not null check (jsonb_typeof(education) = 'object'),
  pathway_summary jsonb not null check (jsonb_typeof(pathway_summary) = 'object'),
  contact jsonb not null check (jsonb_typeof(contact) = 'object'),
  verified_social_links jsonb not null default '[]'::jsonb check (jsonb_typeof(verified_social_links) = 'array'),
  seo jsonb not null check (jsonb_typeof(seo) = 'object'),
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 3. Professional and supplementary experience
create table if not exists public.portfolio_experiences (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  organization text not null,
  role text not null,
  period_label text,
  start_date date,
  end_date date,
  date_precision text not null default 'none' check (date_precision in ('none', 'year', 'month', 'day')),
  is_supplementary boolean not null default false,
  summary text not null,
  additional_note text,
  focus_areas text[] not null default '{}'::text[],
  related_project_slug text,
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 4. Curated projects (public-safe summary fields only)
create table if not exists public.portfolio_projects (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null,
  headline text not null,
  short_description text not null,
  discipline text not null,
  category_label text not null,
  ownership text not null,
  lifecycle_label text,
  stack text[] not null default '{}'::text[],
  repository_url text check (repository_url is null or repository_url ~ '^https://'),
  featured_rank integer check (featured_rank is null or featured_rank >= 1),
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 5. Independently gated project case-study details
create table if not exists public.portfolio_project_details (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.portfolio_projects(id) on delete cascade,
  role_label text not null,
  overview text not null,
  problem text not null,
  approach text not null,
  architecture_summary text not null,
  architecture_nodes jsonb not null default '[]'::jsonb check (jsonb_typeof(architecture_nodes) = 'array'),
  contribution text not null,
  limitations text not null,
  evidence_links jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_links) = 'array'),
  related_innovation_slug text,
  seo jsonb not null check (jsonb_typeof(seo) = 'object'),
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 6. Research, awards, and competition innovation records
create table if not exists public.portfolio_innovations (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title text not null,
  subtitle text,
  category text not null,
  event_name text not null,
  date_label text not null,
  organization text not null,
  role text,
  team_context text not null,
  outcome_label text not null,
  summary text not null,
  related_project_id uuid references public.portfolio_projects(id) on delete set null,
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 7. Independently gated innovation case-study details
create table if not exists public.portfolio_innovation_details (
  id uuid primary key default gen_random_uuid(),
  innovation_id uuid not null unique references public.portfolio_innovations(id) on delete cascade,
  overview text not null,
  problem_and_approach text not null,
  contribution text not null,
  evaluation_summary text,
  approved_metrics jsonb check (approved_metrics is null or jsonb_typeof(approved_metrics) = 'array'),
  recognition text not null,
  evidence_links jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_links) = 'array'),
  seo jsonb not null check (jsonb_typeof(seo) = 'object'),
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 8. Credentials (honors, university representation, 6 Gunadarma + 2 IBM training records; no raw private IDs)
create table if not exists public.portfolio_credentials (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  group_key text not null check (group_key in ('honors_awards', 'university_representation', 'data_science_training', 'generative_ai_training')),
  title text not null,
  issuer text not null,
  credential_type text not null,
  date_label text not null,
  training_period text,
  summary text,
  pathway_key text,
  verification_url text check (verification_url is null or verification_url ~ '^https://'),
  related_innovation_slug text,
  featured_on_home boolean not null default false,
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 9. Technical expertise capability groups
create table if not exists public.portfolio_expertise (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  label text not null,
  technologies text[] not null default '{}'::text[],
  evidence_note text not null,
  evidence_project_slugs text[] not null default '{}'::text[],
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 10. Public-safe asset metadata registry
create table if not exists public.portfolio_assets (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  bucket text not null,
  object_path text not null,
  kind text not null check (kind in ('portrait', 'project_image', 'cv_pdf', 'certificate', 'og_image')),
  mime_type text not null,
  alt_text text not null,
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  checksum text,
  approval_state text not null default 'pending' check (approval_state in ('pending', 'approved', 'revoked')),
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 11. Typed asset associations
create table if not exists public.portfolio_asset_links (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.portfolio_assets(id) on delete cascade,
  entity_type text not null check (entity_type in ('profile', 'project', 'innovation', 'credential')),
  entity_source_key text not null,
  purpose text not null check (purpose in ('hero_portrait', 'public_cv', 'hero_media', 'gallery', 'certificate_preview')),
  sort_order integer not null default 0,
  editorial_state text not null default 'draft' check (editorial_state in ('draft', 'ready_for_review', 'published', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (asset_id, entity_type, entity_source_key, purpose)
);

-- Indexes for deterministic build queries
create index if not exists idx_portfolio_experiences_state_order on public.portfolio_experiences (editorial_state, sort_order);
create index if not exists idx_portfolio_projects_state_order on public.portfolio_projects (editorial_state, sort_order);
create index if not exists idx_portfolio_projects_featured on public.portfolio_projects (editorial_state, featured_rank) where featured_rank is not null;
create index if not exists idx_portfolio_innovations_state_order on public.portfolio_innovations (editorial_state, sort_order);
create index if not exists idx_portfolio_credentials_state_group_order on public.portfolio_credentials (editorial_state, group_key, sort_order);
create index if not exists idx_portfolio_expertise_state_order on public.portfolio_expertise (editorial_state, sort_order);
create index if not exists idx_portfolio_asset_links_entity on public.portfolio_asset_links (entity_type, entity_source_key, sort_order);

-- Updated-at triggers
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
