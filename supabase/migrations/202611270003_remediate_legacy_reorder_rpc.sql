-- Migration: 202611270003_remediate_legacy_reorder_rpc.sql
-- Purpose: Remediate Supabase Security Advisor warnings 0028 & 0029 on legacy SECURITY DEFINER function
--          public.reorder_site_sections(text[]) without modifying or dropping any legacy v2 tables.

begin;

revoke execute on function public.reorder_site_sections(text[]) from public, anon, authenticated;

commit;
