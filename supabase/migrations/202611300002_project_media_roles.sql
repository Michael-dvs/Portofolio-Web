-- Migration: 202611300002_project_media_roles.sql
-- Purpose:
--   1. Expand public.portfolio_asset_links.purpose constraint to support explicit
--      semantic project media roles:
--        - project_logo (<= 1 per project; application icon/mark)
--        - project_cover (<= 1 per project; listing card / archive / homepage cover)
--        - hero_media (<= 1 per project; primary dedicated project screenshot)
--        - gallery (ordered multiple screenshots)
--        - architecture_diagram (ordered technical diagrams)
--   2. Enforce singleton cardinality at the database level for project_logo,
--      project_cover, and hero_media per project.
-- Safe & idempotent; does not modify or expose any private assets.

alter table public.portfolio_asset_links
  drop constraint if exists portfolio_asset_links_purpose_check;

alter table public.portfolio_asset_links
  add constraint portfolio_asset_links_purpose_check
  check (
    purpose in (
      'hero_portrait',
      'public_cv',
      'project_logo',
      'project_cover',
      'hero_media',
      'gallery',
      'architecture_diagram',
      'experience_photo',
      'award_photo',
      'certificate_preview',
      'certificate_pdf',
      'institution_logo',
      'skill_icon',
      'education_logo',
      'pathway_logo',
      'issuer_logo'
    )
  );

-- Enforce at most one active project_logo, project_cover, or hero_media per project.
create unique index if not exists idx_portfolio_asset_links_project_singleton_role
  on public.portfolio_asset_links (entity_type, entity_source_key, purpose)
  where entity_type = 'project'
    and purpose in ('project_logo', 'project_cover', 'hero_media');

notify pgrst, 'reload schema';
