-- Migration: 202611290005_dynamic_asset_registry_and_svg_support.sql
-- Target: fjzwxziydzloptrdhfwa
-- Purpose:
--   1. Extend public.portfolio_assets with optional display_name and attribution_url metadata.
--   2. Expand category and kind CHECK constraints to support dynamic technology/functional icons
--      and reusable institution, company, issuer, and brand logos.
--   3. Expand public.portfolio_asset_links entity_type and purpose constraints for skills,
--      education, pathway, and issuer logo associations.
--   4. Allow sanitized image/svg+xml uploads in portfolio-private and portfolio-public buckets
--      (server-side validated & sanitized; rendered only via <img>, never inline executable SVG).

begin;

-- 1. Additive metadata columns on public.portfolio_assets
alter table public.portfolio_assets
  add column if not exists display_name text,
  add column if not exists attribution_url text;

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_attribution_url_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_attribution_url_check
  check (attribution_url is null or attribution_url ~ '^https://');

-- 2. Expand portfolio_assets category and kind checks
alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_category_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_category_check
  check (category in (
    'profile',
    'experience',
    'projects',
    'research',
    'certificates',
    'documents',
    'logos',
    'icons'
  ));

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
    'og_image',
    'tech_icon',
    'functional_icon',
    'company_logo',
    'issuer_logo',
    'brand_asset'
  ));

-- 3. Expand portfolio_asset_links entity_type and purpose checks
alter table public.portfolio_asset_links
  drop constraint if exists portfolio_asset_links_entity_type_check;
alter table public.portfolio_asset_links
  add constraint portfolio_asset_links_entity_type_check
  check (entity_type in (
    'profile',
    'experience',
    'project',
    'innovation',
    'credential',
    'expertise'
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
    'institution_logo',
    'skill_icon',
    'education_logo',
    'pathway_logo',
    'issuer_logo'
  ));

-- 4. Allow sanitized image/svg+xml in CMS-owned Storage buckets (legacy buckets untouched)
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'application/pdf'
]
where id in ('portfolio-private', 'portfolio-public');

commit;
