-- Migration: 202611300003_media_editor_and_placement_overrides.sql
-- Purpose:
--   1. Add placement-specific `appearance_settings` (JSONB) and `derivative_object_path`
--      columns to `public.portfolio_asset_links` so a single reusable Media Library asset
--      can have independent crops/appearance in different placements without duplicating
--      the original Storage object.
--   2. Safe & idempotent; does not modify existing rows or weaken RLS/Storage policies.

alter table public.portfolio_asset_links
  add column if not exists appearance_settings jsonb not null default '{}'::jsonb,
  add column if not exists derivative_object_path text;

notify pgrst, 'reload schema';
