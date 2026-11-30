-- Migration: 202611300001_asset_normalization_metadata.sql
-- Target: fjzwxziydzloptrdhfwa
-- Purpose:
--   Add backward-compatible, non-destructive asset normalization and optical appearance
--   metadata columns to public.portfolio_assets (preserving original files and existing rows).

begin;

alter table public.portfolio_assets
  add column if not exists normalized_object_path text,
  add column if not exists normalized_width integer,
  add column if not exists normalized_height integer,
  add column if not exists normalization_version integer not null default 0,
  add column if not exists appearance_settings jsonb not null default '{}'::jsonb;

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_normalized_width_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_normalized_width_check
  check (normalized_width is null or normalized_width > 0);

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_normalized_height_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_normalized_height_check
  check (normalized_height is null or normalized_height > 0);

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_normalization_version_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_normalization_version_check
  check (normalization_version >= 0);

alter table public.portfolio_assets
  drop constraint if exists portfolio_assets_appearance_settings_check;
alter table public.portfolio_assets
  add constraint portfolio_assets_appearance_settings_check
  check (jsonb_typeof(appearance_settings) = 'object');

commit;
