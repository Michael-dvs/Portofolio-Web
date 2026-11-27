-- Verification queries to test RLS and publication boundaries as the anonymous role.
-- Run inside a rolled-back transaction after applying migrations and seed.

begin;

set local role anon;

-- 1. Published counts should match approved baseline only
select
  (select count(*) from public.portfolio_profile) as profile_cnt,
  (select count(*) from public.portfolio_experiences) as experiences_cnt,
  (select count(*) from public.portfolio_projects) as projects_cnt,
  (select count(*) from public.portfolio_project_details) as project_details_cnt,
  (select count(*) from public.portfolio_innovations) as innovations_cnt,
  (select count(*) from public.portfolio_innovation_details) as innovation_details_cnt,
  (select count(*) from public.portfolio_credentials) as credentials_cnt,
  (select count(*) from public.portfolio_expertise) as expertise_cnt;

-- 2. Gated rows MUST NOT be visible to anon (both counts must be 0)
select
  (select count(*) from public.portfolio_projects where slug = 'ai-agentic-sre') as gated_sre_visible,
  (select count(*) from public.portfolio_innovation_details) as gated_connexts_detail_visible;

rollback;
