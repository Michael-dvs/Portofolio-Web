-- Migration: 202611290004_backfill_experience_institution_logos.sql
-- Purpose: Backfill institution_logo_key for existing published experience rows
--          so the CMS editor reflects actual institution marks and public
--          rendering can rely strictly on explicit database/CMS state.

begin;

update public.portfolio_experiences
set institution_logo_key = 'bni'
where source_key = 'EXP-BNI'
  and institution_logo_key is null;

update public.portfolio_experiences
set institution_logo_key = 'gunadarma'
where source_key in ('EXP-INSTRUCTOR', 'EXP-LAB')
  and institution_logo_key is null;

commit;
