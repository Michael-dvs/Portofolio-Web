-- DRAFT LOCAL MIGRATION: 202611290001_media_enrichment_support.sql
-- Status: PREPARED LOCALLY ONLY — DO NOT APPLY REMOTELY WITHOUT EXPLICIT OWNER APPROVAL.
-- Target: fjzwxziydzloptrdhfwa
-- Purpose: Extend public.portfolio_assets and public.portfolio_asset_links to support
--          experience photography, captions, multi-page credential previews, and approved PDF references.
-- Rollback: Drop added nullable columns (caption, page_count) and restore prior CHECK constraints.

begin;

-- 1. Optional caption and multi-page metadata on portfolio_assets
alter table public.portfolio_assets
  add column if not exists caption text,
  add column if not exists page_count integer check (page_count is null or page_count >= 1);

-- 2. Extend allowed kind values to include experience/competition photography and certificate PDFs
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
    'og_image'
  ));

-- 3. Extend allowed entity_type and purpose values on portfolio_asset_links
alter table public.portfolio_asset_links
  drop constraint if exists portfolio_asset_links_entity_type_check;

alter table public.portfolio_asset_links
  add constraint portfolio_asset_links_entity_type_check
  check (entity_type in ('profile', 'experience', 'project', 'innovation', 'credential'));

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
    'certificate_pdf'
  ));

-- 4. Register already-uploaded public LePKom photos from the existing `images` bucket
insert into public.portfolio_assets (
  source_key, bucket, object_path, kind, mime_type, alt_text, caption, width, height, approval_state, editorial_state
)
values
  (
    'A-EXP-LEPKOM-LAB',
    'images',
    'WhatsApp Image 2026-06-02 at 13.42.23 (3).jpeg',
    'experience_photo',
    'image/jpeg',
    'Michael Aristyo Rahadiyan seated in front with course participants in the LePKom Universitas Gunadarma computer laboratory during a Go programming session',
    'Go programming course cohort in the LePKom informatics laboratory.',
    1280,
    960,
    'approved',
    'published'
  ),
  (
    'A-EXP-LEPKOM-MENTOR',
    'images',
    'WhatsApp Image 2026-05-30 at 21.50.13 (1).jpeg',
    'experience_photo',
    'image/jpeg',
    'Michael Aristyo Rahadiyan wearing a LePKom Universitas Gunadarma lanyard guiding a student at a workstation during a laboratory session',
    'Hands-on debugging and workstation mentoring during lab practice.',
    960,
    1280,
    'approved',
    'published'
  )
on conflict (source_key) do update set
  alt_text = excluded.alt_text,
  caption = excluded.caption,
  width = excluded.width,
  height = excluded.height;

insert into public.portfolio_asset_links (asset_id, entity_type, entity_source_key, purpose, sort_order, editorial_state)
select id, 'experience', 'EXP-INSTRUCTOR', 'experience_photo', 1, 'published'
from public.portfolio_assets where source_key = 'A-EXP-LEPKOM-LAB'
on conflict do nothing;

insert into public.portfolio_asset_links (asset_id, entity_type, entity_source_key, purpose, sort_order, editorial_state)
select id, 'experience', 'EXP-LAB', 'experience_photo', 2, 'published'
from public.portfolio_assets where source_key = 'A-EXP-LEPKOM-MENTOR'
on conflict do nothing;

commit;
