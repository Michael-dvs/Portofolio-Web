-- PROPOSED canonical copy refinement for Supabase project fjzwxziydzloptrdhfwa
-- Status: PREPARED LOCALLY ONLY — DO NOT APPLY REMOTELY WITHOUT EXPLICIT OWNER APPROVAL.
-- Purpose: Replace generic marketing slogans and em-dash phrasing in database-backed copy
--          with direct, specific engineering descriptions while preserving all verified facts
--          and publication gates.
--
-- Rollback plan: Re-run supabase/seed/seed_portfolio_v3.sql to restore revision 1 wording.

begin;

-- 1. Profile copy: replace abstract slogans with direct headings and invitation
update public.portfolio_profile
set
  about_heading = 'About me',
  contact = jsonb_set(
    jsonb_set(
      contact,
      '{heading}',
      to_jsonb('Get in touch'::text)
    ),
    '{invitation}',
    to_jsonb('Reach out by email to discuss software engineering, applied AI, or system reliability, or review my repositories and background below.'::text)
  )
where source_key = 'primary';

-- 2. Project headlines: replace generic taglines with plain descriptions of what each tool does
update public.portfolio_projects
set headline = 'Offline AI for Windows file analysis'
where source_key = 'P-WIN';

update public.portfolio_projects
set headline = 'A WhatsApp assistant for business operations'
where source_key = 'P-BOT';

update public.portfolio_projects
set headline = 'A desktop music player built with Go and React.'
where source_key = 'P-MUS';

update public.portfolio_projects
set headline = 'Bank statement PDF to Excel converter'
where source_key = 'P-FIN';

-- 3. Research & innovation records: remove em-dash formatting while keeping exact verified facts
update public.portfolio_innovations
set outcome_label = '1st Place, AI Innovation (KOMPRES 16)'
where source_key = 'I-CONNEXTS';

update public.portfolio_innovations
set
  title = 'Windexer (GEMASTIK 2026)',
  outcome_label = 'Selected University Delegate, GEMASTIK 2026'
where source_key = 'I-GEMASTIK';

update public.portfolio_innovations
set outcome_label = 'Selected University Delegate, SATRIA DATA 2026'
where source_key = 'I-SATRIA';

-- 4. Synchronize corresponding credential titles with innovation records
update public.portfolio_credentials
set title = '1st Place, AI Innovation (KOMPRES 16)'
where source_key = 'C-AWARD';

update public.portfolio_credentials
set title = 'Selected University Delegate, GEMASTIK 2026'
where source_key = 'C-GEM';

update public.portfolio_credentials
set title = 'Selected University Delegate, SATRIA DATA 2026'
where source_key = 'C-SAT';

-- 5. Bump published release marker for atomic build snapshot tracking
update public.portfolio_release
set
  revision_number = revision_number + 1,
  content_baseline = 'content.md v1.0 + direct copy refinement',
  published_at = timezone('utc', now())
where release_key = 'current';

commit;
